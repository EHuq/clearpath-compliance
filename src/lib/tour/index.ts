/**
 * The guided feature tour. Each flow is a list of steps on the real screens, each with the person who does it.
 * The visitor does the work, and the tour moves on when it sees the step is done, even if they did it in another
 * order. Next also works, and Skip does the step through the same domain functions, so nobody gets stuck.
 */
import { z } from "zod";
import { STAFF, type StaffActor } from "../core/actors";
import { ASSET_SELECT, getAsset, parseRef, submitAsset, submitRevision } from "../core/assets";
import { db, rows } from "../core/db";
import { AppError } from "../core/errors";
import { EVENT_LABEL } from "../audit";
import { formatDay, torontoDay } from "../core/format";
import type { Actor, Asset, Finding, Rate, SubmissionInput, Version } from "../core/types";
import { partnerActor, partnerLink, type Partner } from "../partners";
import { assign } from "../queue";
import { changeRate, getRate, getRates, rateImpact } from "../rates";
import { decideFinding, isReviewable, requestChanges } from "../review";

export const FLOW_IDS = ["check", "queue", "review", "audit", "partners", "rates", "dashboard"] as const;
export type FlowId = (typeof FLOW_IDS)[number];

const varsSchema = z.object({
  /** When the flow began, so its own ad and rate change can be recognised. */
  startedAt: z.number(),
  ref: z.string().optional(),
  partnerId: z.number().optional(),
  rateId: z.string().optional(),
  /** The first draft was submitted before it was fixed, so the fix is a new ad. */
  early: z.boolean().optional(),
});
type Vars = z.infer<typeof varsSchema>;
export const tourStateSchema = z.object({
  active: z.object({ flow: z.enum(FLOW_IDS), step: z.number().int().min(0), vars: varsSchema }).nullable(),
  done: z.array(z.enum(FLOW_IDS)),
});
export type TourState = z.infer<typeof tourStateSchema>;
export const TOUR_COOKIE = "tour";
export const TOUR_PANEL_COOKIE = "tour_panel";

/** Reads the cookie. Anything unreadable means no tour is running. */
export function parseTour(cookie: string | undefined): TourState {
  try {
    return tourStateSchema.parse(JSON.parse(cookie ?? ""));
  } catch {
    return { active: null, done: [] };
  }
}

/** One instruction. `copy` is text to paste into the page. */
export interface Task { text: string; copy?: string }
interface Step {
  title: string;
  /** Who does this step. "partner" is the affiliate in vars.partnerId. */
  as: "maya" | "priya" | "ruth" | "partner";
  /** What to do, in order. */
  tasks: (vars: Vars) => Task[] | Promise<Task[]>;
  /** What to look for afterwards. */
  notice: string;
  path: (vars: Vars) => string | Promise<string>;
  /** The data-tour value of the part of the screen to outline. */
  target: (vars: Vars) => string;
  /** Whether the visitor has done it, and what to say when they have not. Left out when there is nothing to do but look. */
  check?: { done: (vars: Vars) => Promise<boolean>; waiting: string };
  /** The same, for work that is never saved: a data-tour value that is on screen once it is done. `stay` leaves it to the visitor to move on. */
  shows?: { target: string; waiting: string; stay?: boolean };
  /** Brings the data to the point this step needs, when the step before was skipped. */
  enter?: (vars: Vars) => Promise<Partial<Vars> | void>;
}
interface Flow { title: string; summary: string; start?: () => Promise<Partial<Vars>>; steps: Step[] }

// People and lookups

const staffActor = (id: string): StaffActor => ({ kind: "staff", ...STAFF.find((person) => person.id === id)! });
const maya = staffActor("maya");
const priya = staffActor("priya");
const ruth = staffActor("ruth");

const inDays = (days: number) => torontoDay(new Date(Date.now() + days * 86_400_000));
const gone = () => new AppError("not_found", "The sample data has changed since this walkthrough started. Start it again.");

async function detailOf(vars: Vars) {
  const id = vars.ref ? parseRef(vars.ref) : null;
  return (id && await getAsset(id)) || Promise.reject(gone());
}
async function partnerOf(vars: Vars): Promise<Partner> {
  const [partner] = await rows<Partner>(db(), "SELECT id, name, contact_email, active, access_token AS token FROM partners WHERE id = $1 AND active", [vars.partnerId ?? 0]);
  return partner ?? Promise.reject(gone());
}
const portal = async (vars: Vars) => partnerLink(vars.partnerId ?? 0, ruth);
const adPath = (vars: Vars) => `/assets/${vars.ref}`;
const adTarget = (vars: Vars) => `ad-${vars.ref}`;

// Sample ads. Good versions quote the library, so they stay right after a rate change.

async function wording(rateId: string): Promise<string> {
  return (await getRate(rateId))?.display ?? "";
}
type AdText = Pick<SubmissionInput, "body" | "disclosures">;
async function cardText(lead: string): Promise<AdText> {
  const apr = await wording("card_apr");
  return { body: `${lead} ${await wording("card_intro")}, then ${apr}.`, disclosures: `Subject to credit approval. After the intro period, the ongoing APR is ${apr.replace(/ APR$/, "")}. Annual fee: $0.` };
}
const loanTerms = "Prequalification is not a commitment to lend. Subject to credit approval. An origination fee may be deducted from the loan amount.";

const checkedAd = (): SubmissionInput => ({
  title: "Balance transfer weekend post", product: "credit_card", channel: "social", launchDate: inDays(5),
  body: "0% APR! Guaranteed approval and no hidden fees.", disclosures: "",
});
const urgentAd = (): SubmissionInput => ({
  title: "Last-minute loan email", product: "personal_loan", channel: "email", launchDate: inDays(1),
  body: "Need cash by Friday? Get a personal loan with guaranteed approval and no hidden fees. Act now!", disclosures: "",
});
const travelAd = (): SubmissionInput => ({
  title: "Travel card launch post", product: "credit_card", channel: "social", launchDate: inDays(3),
  body: "Your next trip starts here. 0% APR on everything you book, plus 2% cash back every day. Act now!", disclosures: "",
});
const partnerAd = (): SubmissionInput => ({
  title: "Five ways to pay for a renovation", product: "personal_loan", channel: "affiliate_page", launchDate: inDays(4),
  body: "A ClearPath loan can cover a new kitchen, with rates from 7.49% APR and instant approval.", disclosures: "We earn a commission if you apply through links on this page.",
});
/** Keeps "Act now!", which the reviewer dismisses on version 1, so version 2 can show the earlier reason. */
const travelFix = async (): Promise<AdText> => {
  const { body, disclosures } = await cardText("Your next trip starts here, with 2% cash back every day.");
  return { body: `${body} Act now!`, disclosures };
};
const DISMISS_REASON = "The campaign really does end this week.";
const partnerFix = async (): Promise<AdText> => ({
  body: `We earn a commission if you apply through links on this page.\nA ClearPath loan can cover a new kitchen. Current rates: ${await wording("loan_apr")}. See if you prequalify.`,
  disclosures: loanTerms,
});
const CHANGE_NOTE = "Replaced the claims you flagged and added the full terms.";

// Doing a skipped step

/** The ad submitted during this flow, if any. */
async function submittedRef(vars: Vars): Promise<string | undefined> {
  if (vars.ref) return vars.ref;
  const [mine] = await rows<Asset>(db(), `${ASSET_SELECT} WHERE a.partner_id IS NULL AND a.submitted_at >= $1 ORDER BY a.id DESC LIMIT 1`, [new Date(vars.startedAt)]);
  return mine?.ref;
}
async function ensureSubmitted(vars: Vars, ad: SubmissionInput): Promise<Partial<Vars>> {
  return { ref: await submittedRef(vars) ?? (await submitAsset(ad, maya)).ref };
}

async function sendBack(version: Version, findings: Finding[], note: string): Promise<void> {
  for (const finding of findings) {
    if (finding.versionId !== version.id || finding.decision !== "open") continue;
    await decideFinding(finding.id, finding.severity === "low" ? { decision: "dismissed", reason: DISMISS_REASON } : { decision: "accepted" }, priya);
  }
  await requestChanges(version.id, note, priya);
}
/** Sends version 1 back when nobody has decided it yet. */
async function ensureSentBack(vars: Vars): Promise<void> {
  const { asset, versions, findings } = await detailOf(vars);
  if (versions.length === 1 && isReviewable(asset.status)) await sendBack(versions[0], findings, "Please fix the marked claims.");
}
async function ensureRevised(vars: Vars, fix: () => Promise<AdText>, submitter: Actor): Promise<void> {
  await ensureSentBack(vars);
  const { asset, versions } = await detailOf(vars);
  if (asset.status === "changes_requested") await submitRevision(asset.id, versions[0].id, { ...await fix(), changeNote: CHANGE_NOTE, keepImage: true }, submitter);
}

/** Two values for each rate, so the walkthrough can run again and again. */
const NEW_RATES: Record<string, [Pick<Rate, "percents" | "display">, Pick<Rate, "percents" | "display">]> = {
  loan_apr: [{ percents: [9.49, 29.99], display: "9.49% to 29.99% APR" }, { percents: [8.99, 29.99], display: "8.99% to 29.99% APR" }],
  card_apr: [{ percents: [20.49, 28.99], display: "20.49% to 28.99% variable APR" }, { percents: [19.99, 28.99], display: "19.99% to 28.99% variable APR" }],
  mortgage_30yr: [{ percents: [6.38, 6.54], display: "6.38% interest rate, 6.54% APR" }, { percents: [6.25, 6.41], display: "6.25% interest rate, 6.41% APR" }],
};
function newRate(rate: Rate): Pick<Rate, "percents" | "display"> {
  const [first, second] = NEW_RATES[rate.id];
  return first.percents[0] === rate.percents[0] ? second : first;
}
/** An ad's text with the current rate, and its repayment example worked out again. Null when it already matches, because the rate was changed back. */
async function currentText(vars: Vars): Promise<AdText | null> {
  const { versions: [latest] } = await detailOf(vars);
  const { id, percents } = await rateOf(vars);
  const [change] = await rows<{ from: string }>(db(), "SELECT detail->>'from' AS from FROM events WHERE type = 'rate_changed' AND detail->>'rateId' = $1 ORDER BY id DESC LIMIT 1", [id]);
  const old = [...(change?.from ?? "").matchAll(/(\d+(?:\.\d+)?)%/g)].map((match) => Number(match[1]));
  const update = (text: string) => text
    .replace(/(\d+(?:\.\d+)?)%/g, (all, value: string) => { const index = old.indexOf(Number(value)); return percents[index] === undefined ? all : `${percents[index]}%`; })
    .replace(/(Example: [^$]*\$)([\d,]+)(.*? )(\d+)( monthly payments of \$)[\d,]+\.\d\d/g, (_, lead: string, amount: string, middle: string, months: string, label: string) => {
      const monthly = percents[0] / 1200;
      const payment = Number(amount.replaceAll(",", "")) * monthly / (1 - (1 + monthly) ** -Number(months));
      return `${lead}${amount}${middle}${months}${label}${payment.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    });
  const [body, disclosures] = [update(latest.body), update(latest.disclosures)];
  return body === latest.body && disclosures === latest.disclosures ? null : { body, disclosures };
}
const rateChanged = async (vars: Vars) => (await rateOf(vars)).updatedAt.getTime() >= vars.startedAt;
async function rateOf(vars: Vars): Promise<Rate> {
  return await getRate(vars.rateId ?? "") ?? Promise.reject(gone());
}

// The flows

const SUBMITTED = { done: async (vars: Vars) => Boolean(await submittedRef(vars)), waiting: "The ad isn't submitted yet." };
const sentBack = async (vars: Vars) => {
  const { asset, versions } = await detailOf(vars);
  return versions.length > 1 || asset.status === "changes_requested";
};
const REVISED = { done: async (vars: Vars) => (await detailOf(vars)).versions.length > 1, waiting: "Version 2 hasn't been sent yet." };
const revisionTasks = ({ body, disclosures }: AdText): Task[] => [
  { text: "Replace the ad copy with this:", copy: body },
  { text: "Replace the disclosures with this:", copy: disclosures },
  { text: "Say what you changed:", copy: CHANGE_NOTE },
];

const FLOWS: Record<FlowId, Flow> = {
  check: {
    title: "AI check before review",
    summary: "Marketers find and fix problems before a reviewer sees the ad.",
    steps: [
      {
        title: "Check a draft with mistakes", as: "maya", path: () => "/submit", target: () => "ad-form",
        tasks: () => [
          { text: "Choose Credit card as the product and Social as the channel." },
          { text: "Paste this into Ad copy:", copy: checkedAd().body },
          { text: "Press Check draft. The AI can take up to a minute. Don't submit it yet." },
        ],
        notice: "Each finding quotes the exact words, names its source and suggests a fix. It also says whether a fixed rule or the AI found it.",
        shows: { target: "check-result", waiting: "The draft hasn't been checked yet." },
      },
      {
        title: "Fix it and check again", as: "maya", path: () => "/submit", target: () => "ad-form",
        // Submitting the first draft must not skip the fix, or count as submitting the fixed ad.
        enter: async (vars) => (await submittedRef(vars) ? { early: true, ref: undefined, startedAt: Date.now() } : { early: false }),
        tasks: async ({ early }) => {
          const { body, disclosures } = await cardText("Move your balance and save.");
          return [
            { text: early ? "You already submitted that draft, so fix it as a new ad. Choose Credit card and Social." : "Read the findings beside the form. Keep Credit card and Social selected." },
            { text: "Replace the ad copy with this:", copy: body },
            { text: "Paste this into Disclosures:", copy: disclosures },
            { text: early ? "Press Check draft." : "Press Check again." },
          ];
        },
        shows: { target: "check-result", waiting: "The fixed draft hasn't been checked yet." },
        notice: "The serious findings should be gone. Without this check, they would have cost a round of email with compliance.",
      },
      {
        title: "Submit it", as: "maya", path: () => "/submit", target: () => "ad-form",
        tasks: () => [
          { text: "Give the ad a title:", copy: checkedAd().title },
          { text: "Pick any launch date." },
          { text: "Press Submit for review. The ad's own page opens." },
        ],
        notice: "Maya may submit with findings open if she disagrees. The check advises, and a person decides.",
        check: SUBMITTED,
      },
      {
        title: "See what the reviewer gets", as: "priya", path: adPath, target: () => "findings",
        tasks: () => [
          { text: "Look at the ad you just submitted. The numbered blocks show each problem, and the darkest are the most serious." },
          { text: "Compare the findings with what Maya saw. If the AI check is still running, wait a moment." },
          { text: "Decide any open findings, then press Approve. The next ad opens." },
        ],
        check: { done: async (vars) => !isReviewable((await detailOf(vars)).asset.status), waiting: "The ad hasn't been decided yet." },
        notice: "The check runs again on the submitted version, so the reviewer never depends on the marketer's result.",
        enter: async (vars) => ensureSubmitted(vars, { ...checkedAd(), ...await cardText("Move your balance and save.") }),
      },
    ],
  },
  queue: {
    title: "Intake and priority queue",
    summary: "One form for every ad, and a queue sorted by urgency.",
    steps: [
      {
        title: "Submit an urgent ad", as: "maya", path: () => "/submit", target: () => "ad-form",
        tasks: () => [
          { text: "Give the ad a title:", copy: urgentAd().title },
          { text: "Choose Personal loan as the product and Email as the channel." },
          { text: `Set the launch date to tomorrow, ${formatDay(inDays(1))}.` },
          { text: "Paste this into Ad copy:", copy: urgentAd().body },
          { text: "Press Submit for review." },
        ],
        notice: "Every ad arrives with its product, channel and launch date, so nobody has to ask for them.",
        check: SUBMITTED,
      },
      {
        title: "Find it in the queue", as: "priya", path: () => "/", target: adTarget,
        tasks: () => [{ text: "Find your ad. It is outlined in the list." }, { text: "Read its priority and the reasons under its title." }, { text: "Look at the blocks. Each one is a finding, and the darkest are the most serious. A plus means there are more than fit." }],
        notice: "The queue says why each ad is where it is. Launch date, findings and waiting time all count.",
        enter: (vars) => ensureSubmitted(vars, urgentAd()),
      },
      {
        title: "Take the ad", as: "priya", path: () => "/", target: adTarget,
        tasks: () => [{ text: "On the outlined ad, press Assign to me." }],
        notice: "Everyone sees who has each ad, so two people don't review the same one.",
        check: { done: async (vars) => { const { asset } = await detailOf(vars); return asset.assignedTo !== null || !isReviewable(asset.status); }, waiting: "The ad still has no reviewer." },
      },
      {
        title: "Work through your own list", as: "priya", path: () => "/?show=mine", target: () => "review-next",
        tasks: () => [{ text: "Look at the ads assigned to you." }, { text: "Press Review next ad." }],
        notice: "It opens your most urgent ad. After each decision the next one opens by itself, and the list stays beside it.",
        enter: async (vars) => {
          const { asset } = await detailOf(vars);
          if (!asset.assignedTo && isReviewable(asset.status)) await assign(asset.id, priya.id, priya);
        },
      },
    ],
  },
  review: {
    title: "Review and compare versions",
    summary: "The full round trip: review, send back, fix, compare, approve.",
    start: async () => {
      const ad = travelAd();
      const [untouched] = await rows<Asset>(db(),
        `${ASSET_SELECT} WHERE a.title = $1 AND a.partner_id IS NULL AND a.status = 'in_review'
           AND (SELECT count(*) FROM versions WHERE asset_id = a.id) = 1
           AND NOT EXISTS (SELECT 1 FROM findings f JOIN versions v ON v.id = f.version_id WHERE v.asset_id = a.id AND f.decision <> 'open')
         ORDER BY a.id LIMIT 1`, [ad.title]);
      return { ref: untouched?.ref ?? (await submitAsset(ad, maya)).ref };
    },
    steps: [
      {
        title: "Decide each finding", as: "priya", path: adPath, target: () => "findings",
        tasks: () => [
          { text: "On each high finding, press Accept: must be fixed." },
          { text: "On Pressure wording, press Dismiss and paste this reason:", copy: DISMISS_REASON },
          { text: "Press Dismiss finding." },
        ],
        notice: "Each numbered block in the ad matches a finding, and darker means more serious. A dismissal always needs a reason, and it stays on record.",
        check: {
          done: async (vars) => await sentBack(vars) || (await detailOf(vars)).findings.every(({ decision }) => decision !== "open"),
          waiting: "Some findings still need a decision.",
        },
      },
      {
        title: "Send it back", as: "priya", path: adPath, target: () => "decision",
        tasks: () => [
          { text: "See why Approve is switched off." },
          { text: "Add a note for Maya:", copy: "Please put the intro terms next to the offer." },
          { text: "Press Request changes. The next ad in the queue opens." },
        ],
        notice: "Maya gets the note and the accepted findings together, not across several emails.",
        check: { done: sentBack, waiting: "The ad hasn't been sent back yet." },
      },
      {
        title: "Marketing gets the ad back", as: "maya", path: () => "/", target: adTarget,
        tasks: () => [{ text: "Find the outlined ad under Needs your changes." }],
        notice: "Maya's home page shows her own work, not the review queue.",
        enter: ensureSentBack,
      },
      {
        title: "Fix it and send version 2", as: "maya", path: adPath, target: () => "revise",
        tasks: async () => [
          { text: "Read What to fix. The form is below it." },
          ...revisionTasks(await travelFix()),
          { text: "Press Submit version 2." },
        ],
        notice: "Maya sees only what must be fixed. The dismissed finding is hidden.",
        check: REVISED,
      },
      {
        title: "Compare the versions", as: "priya", path: adPath, target: () => "compare",
        tasks: () => [{ text: "Read what changed from version 1 to version 2, below the findings." }, { text: "Check which findings are fixed, remaining or new." }],
        notice: "New words are underlined and removed words are struck through, so Priya doesn't read the whole ad again.",
        enter: (vars) => ensureRevised(vars, travelFix, maya),
      },
      {
        title: "Approve it", as: "priya", path: adPath, target: () => "decision",
        tasks: () => [
          { text: "On Pressure wording, press Reuse earlier reason, then Dismiss finding." },
          { text: "Decide any other findings. The AI may add one." },
          { text: "Wait if the AI check is still running. The page updates by itself." },
          { text: "Press Approve. Tick the box first if the AI didn't run." },
        ],
        notice: "The approval covers this exact version. A lead like Ruth may do any of these steps too, and the audit trail says so if she approves an ad she sent.",
        check: { done: async (vars) => (await detailOf(vars)).asset.status === "approved", waiting: "The ad isn't approved yet." },
      },
    ],
  },
  audit: {
    title: "Audit trail and export",
    summary: "Who did what, when and why, ready for an auditor.",
    start: async () => {
      const [found] = await rows<{ ref: string }>(db(),
        `SELECT 'CP-' || (1000 + a.id) AS ref FROM assets a JOIN events e ON e.asset_id = a.id
         GROUP BY a.id ORDER BY a.status = 'approved' DESC, count(*) DESC, a.id LIMIT 1`);
      return found ?? Promise.reject(gone());
    },
    steps: [
      {
        title: "Follow one ad from start to finish", as: "priya", path: () => "/audit", target: () => "filters",
        tasks: (vars) => [
          { text: "Paste this into Ad number:", copy: vars.ref },
          { text: "Press Apply filters." },
          { text: "Read the history. The newest action is at the top." },
        ],
        notice: "It shows each version, finding, decision and note, with a name and time.",
      },
      {
        title: "See why findings were dismissed", as: "priya", path: () => "/audit", target: () => "filters",
        tasks: () => [
          { text: `Set Action to ${EVENT_LABEL.finding_dismissed}.` },
          { text: "Press Apply filters and read the reasons." },
        ],
        notice: "Every overruled finding has a person and a reason. Email threads often lose this.",
      },
      {
        title: "Export it", as: "priya", path: () => "/audit", target: () => "export",
        tasks: () => [{ text: "Press Export all as CSV." }, { text: "Open the file, or just note that it downloaded." }],
        notice: "The export follows the filters you set. The database refuses any change to these records.",
      },
    ],
  },
  partners: {
    title: "Affiliate submission links",
    summary: "Partners submit and fix ads through a private link, with no account.",
    start: async () => {
      const ad = partnerAd();
      const [waiting] = await rows<Asset>(db(),
        `${ASSET_SELECT} WHERE a.title = $1 AND p.active AND a.status = 'changes_requested' ORDER BY a.id LIMIT 1`, [ad.title]);
      if (waiting) return { ref: waiting.ref, partnerId: waiting.partnerId! };
      const [partner] = await rows<Partner>(db(),
        "SELECT id, name, contact_email, active, access_token AS token FROM partners WHERE active ORDER BY name <> 'BorrowBright Blog', id LIMIT 1");
      if (!partner) throw gone();
      const { ref } = await submitAsset(ad, partnerActor(partner));
      await ensureSentBack({ startedAt: Date.now(), ref });
      return { ref, partnerId: partner.id };
    },
    steps: [
      {
        title: "Share a private link", as: "ruth", path: () => "/partners", target: (vars) => `partner-${vars.partnerId}`,
        tasks: () => [
          { text: "In the outlined row, press Show link." },
          { text: "Ruth would send this link to the partner. Here, press Next to open it as the partner." },
        ],
        notice: "Each partner has its own link. Replace link cuts off the old one at once.",
        shows: { target: "partner-link", waiting: "The link isn't showing yet.", stay: true },
      },
      {
        title: "Open the portal as the partner", as: "partner", path: portal, target: adTarget,
        tasks: () => [{ text: "Look around the partner's home page." }, { text: "Open the outlined ad, which needs changes." }],
        notice: "The partner sees only its own ads, and none of the staff menus.",
      },
      {
        title: "Fix the ad and send it back", as: "partner", path: async (vars) => `${await portal(vars)}/ads/${vars.ref}`, target: () => "revise",
        tasks: async () => [
          { text: "Read What to change. The form is below it." },
          ...revisionTasks(await partnerFix()),
          { text: "Press Check draft if you want to test the fix first." },
          { text: "Press Send new version." },
        ],
        notice: "Feedback has the exact words and a fix. Reviewer names and dismissed findings stay private.",
        check: REVISED,
        enter: ensureSentBack,
      },
      {
        title: "Review the partner's fix", as: "priya", path: adPath, target: () => "compare",
        tasks: () => [{ text: "Read what the partner changed, below the findings." }, { text: "Check that the old findings are fixed." }],
        notice: "Partner ads use the same queue, checks and audit trail as ClearPath's own ads.",
        enter: async (vars) => ensureRevised(vars, partnerFix, partnerActor(await partnerOf(vars))),
      },
    ],
  },
  rates: {
    title: "Rate changes find outdated ads",
    summary: "Change a rate once, and every live ad that quotes it comes back.",
    start: async () => {
      const impacts = await Promise.all((await getRates()).filter(({ id }) => NEW_RATES[id]).map(async ({ id }) => ({ id, impact: await rateImpact(id) })));
      const [best] = impacts.sort((a, b) => b.impact.live.length - a.impact.live.length || b.id.localeCompare(a.id));
      const ad = best && (best.impact.live[0] ?? best.impact.alreadyReopened[0]);
      return ad ? { rateId: best.id, ref: ad.ref } : Promise.reject(gone());
    },
    steps: [
      {
        title: "See which ads quote a rate", as: "ruth", path: (vars) => `/rates/${vars.rateId}`, target: () => "rate-impact",
        tasks: () => [{ text: "Read the list of ads that quote this rate." }, { text: "Look for the partners who would need to be told." }],
        notice: "With a spreadsheet, someone would have to open every live ad to find these.",
      },
      {
        title: "Change the rate", as: "ruth", path: (vars) => `/rates/${vars.rateId}`, target: () => "rate-form",
        tasks: async (vars) => {
          const rate = await rateOf(vars);
          // Once changed, keep showing the value that was used.
          const { percents, display } = await rateChanged(vars) ? rate : newRate(rate);
          return [
            { text: "Replace Percentages with this:", copy: percents.join(", ") },
            { text: "Replace Approved wording with this:", copy: display },
            { text: "Press the Change rate button. It says how many live ads will reopen." },
          ];
        },
        notice: "Only the lead can change a rate.",
        check: { done: rateChanged, waiting: "The rate hasn't changed yet." },
      },
      {
        title: "Outdated ads top the queue", as: "priya", path: () => "/", target: adTarget,
        tasks: () => [{ text: "Find the outlined ad. It was approved until the rate changed." }, { text: "Read the reasons under its title." }],
        notice: "The reason is Live ad with an outdated rate, and these ads rank as urgent.",
        enter: async (vars) => {
          const rate = await rateOf(vars);
          if (!await rateChanged(vars)) await changeRate(rate.id, newRate(rate), ruth);
        },
      },
      {
        title: "Open one", as: "priya", path: adPath, target: () => "findings",
        tasks: () => [{ text: "Find the finding about the old rate." }, { text: "Read its suggested fix." }],
        notice: "It quotes the old number and gives the new approved wording as the fix.",
      },
      {
        title: "Fix it and approve it", as: "priya", path: adPath, target: () => "ad",
        tasks: async (vars) => {
          const fixed = await currentText(vars);
          if (!fixed) return [{ text: "This ad now has the current rate. Read what changed, and wait if the AI check is running. Dismiss any finding that no longer applies." }, { text: "Press Approve." }];
          const { body, disclosures } = fixed;
          return [
            { text: "Press Edit this ad." },
            { text: "Replace the ad copy with this. Only the rate is new:", copy: body },
            { text: "Replace the disclosures with this:", copy: disclosures },
            { text: "Watch the fixed rules update as you type, then press Save and check." },
            { text: "Read what changed. When the AI check finishes, decide anything left and press Approve." },
          ];
        },
        notice: "No round trip for a small fix. The partner sees the approved wording, and the audit trail says who edited it and who approved it.",
        // The ad was approved before the rate changed, so only an approval since then counts.
        check: { done: async (vars) => { const { asset } = await detailOf(vars); return asset.status === "approved" && (asset.approvedAt?.getTime() ?? 0) >= vars.startedAt; }, waiting: "The ad isn't approved yet." },
      },
    ],
  },
  dashboard: {
    title: "Throughput dashboard",
    summary: "How fast ads move, where they wait, and any metric you want to add.",
    steps: [
      {
        title: "Check the speed of review", as: "ruth", path: () => "/dashboard", target: () => "stats",
        tasks: () => [{ text: "Read the four numbers." }, { text: "Press Last 90 days to compare, or pick a product or channel above." }],
        notice: "Time waiting on compliance is separate from time with the submitter, so the lead can see which side is slow.",
      },
      {
        title: "Compare work in and out", as: "ruth", path: () => "/dashboard", target: () => "weekly",
        tasks: () => [{ text: "Hover over a week to see its numbers." }],
        notice: "When submitted stays above approved, the backlog is growing.",
      },
      {
        title: "Find what to fix next", as: "ruth", path: () => "/dashboard", target: () => "bottlenecks",
        tasks: () => [{ text: "Find the status with the longest wait. Each block is an ad." }, { text: "Below the chart, find the most common finding." }],
        notice: "A common finding shows what to teach submitters. One that is often dismissed may be a false alarm.",
      },
      {
        title: "Build your own metric", as: "ruth", path: () => "/dashboard", target: () => "metrics",
        tasks: () => [
          { text: "Press Add a metric, then pick an example or make your own choices. The preview follows along." },
          { text: "Press Add to dashboard." },
          { text: "In the table of ads further down, press a column heading to sort it." },
        ],
        notice: "This replaces the counts and pivot tables a team keeps in Excel. Each person's setup is remembered in their browser.",
      },
    ],
  },
};

// What the page and the actions use

/** Starts a flow at its first step, and prepares a sample ad when the flow needs one. */
export async function startFlow(flow: FlowId): Promise<NonNullable<TourState["active"]>> {
  const startedAt = Date.now();
  return { flow, step: 0, vars: { startedAt, ...await FLOWS[flow].start?.() } };
}

/** Moves to a step. Runs `enter` for each step passed on the way, in order. */
export async function moveTo(active: NonNullable<TourState["active"]>, step: number): Promise<NonNullable<TourState["active"]>> {
  const { steps } = FLOWS[active.flow];
  const next = Math.min(Math.max(step, 0), steps.length - 1);
  let { vars } = active;
  for (const { enter } of steps.slice(active.step + 1, next + 1)) vars = { ...vars, ...await enter?.(vars) };
  return { ...active, step: next, vars };
}

/** What is still missing from the current step, or null when it is done. */
export async function waitingFor({ flow, step, vars }: NonNullable<TourState["active"]>): Promise<string | null> {
  const check = FLOWS[flow].steps[step]?.check;
  return check && !(await check.done(vars)) ? check.waiting : null;
}

/**
 * The step to open because the visitor has done the current one, or a later one. Null when there is nothing to move on from.
 * Finishing the last step returns the last step itself.
 */
export async function progress({ flow, step, vars }: NonNullable<TourState["active"]>): Promise<number | null> {
  const { steps } = FLOWS[flow];
  // The first draft of the check flow is meant to be fixed, so submitting it only leads to the fix.
  if (flow === "check" && step === 0) return await submittedRef(vars) ? 1 : null;
  const known = { ...vars, ref: await submittedRef(vars) };
  for (let index = steps.length - 1; index >= step; index--) {
    // Later steps may ask about an ad that does not exist yet.
    if (await steps[index].check?.done(known).catch(() => false)) return Math.min(index + 1, steps.length - 1);
  }
  return null;
}

/** Where the current step happens, and the staff member to switch to. Null means no switch: partners have no staff account. */
export async function placeOf({ flow, step, vars }: NonNullable<TourState["active"]>): Promise<{ href: string; staffId: string | null }> {
  const { path, as } = FLOWS[flow].steps[step] ?? FLOWS[flow].steps[0];
  return { href: await path(vars), staffId: as === "partner" ? null : as };
}

export interface TourView {
  flows: { id: FlowId; title: string; summary: string; steps: number; done: boolean }[];
  active: null | {
    flow: FlowId; title: string; index: number; href: string; staffId: string | null; target: string; tasks: Task[]; shows: Step["shows"] | null;
    /** Whether to ask /api/tour if this step, or a later one, is done. */
    watched: boolean;
    /** Whether the tour moves on when this step is done. */
    auto: boolean;
    /** The next step's screen, when opening it is all that is left to do here. */
    nextHref: string | null;
    steps: { title: string; who: string; role: string; notice: string }[];
  };
}
/** Everything the sidebar shows. If the sample data was rebuilt mid-tour, it falls back to the feature list. */
export async function tourView({ active, done }: TourState): Promise<TourView> {
  const flows = FLOW_IDS.map((id) => ({ id, title: FLOWS[id].title, summary: FLOWS[id].summary, steps: FLOWS[id].steps.length, done: done.includes(id) }));
  if (!active) return { flows, active: null };
  try {
    const { title, steps } = FLOWS[active.flow];
    const index = Math.min(active.step, steps.length - 1);
    const partnerName = active.vars.partnerId ? (await partnerOf(active.vars)).name : "";
    return {
      flows,
      active: {
        flow: active.flow, title, index, ...await placeOf({ ...active, step: index }), target: steps[index].target(active.vars), tasks: await steps[index].tasks(active.vars), shows: steps[index].shows ?? null,
        watched: steps.slice(index).some(({ check }) => check),
        auto: Boolean(steps[index].check || (steps[index].shows && !steps[index].shows.stay)),
        nextHref: !steps[index].check && steps[index + 1] ? await steps[index + 1].path(active.vars) : null,
        steps: steps.map(({ title, as, notice }) => {
          const person = as === "partner" ? { name: partnerName, role: "affiliate" } : staffActor(as);
          return { title, who: person.name, role: person.role, notice };
        }),
      },
    };
  } catch (error) {
    console.error("The tour could not continue", error);
    return { flows, active: null };
  }
}
