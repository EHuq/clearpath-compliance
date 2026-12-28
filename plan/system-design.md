# System design

## Goal

Raise the number of ads the compliance team can clear, without lowering the standard. The research points to repeated back-and-forth as the likely main delay, so problems should be caught before a reviewer opens the ad.

## Parts

```mermaid
flowchart LR
  M[Marketer] --> UI
  R[Reviewer / lead] --> UI
  P[Affiliate<br/>private link] --> UI
  subgraph App[Next.js app on Vercel]
    UI[Pages] --> A[Server actions]
    A --> D[Domain modules<br/>src/lib]
    D --> F[Fixed rules]
    D --> G[AI check]
  end
  D <--> DB[(Neon Postgres)]
  G <--> AI[Gemini API<br/>free tier]
```

| Layer | Does | Does not |
| --- | --- | --- |
| Pages (`src/app`) | Read through domain modules, show results | Contain SQL or decide permissions |
| Server actions (`actions.ts` beside a page) | Find the actor, parse the form, call one domain function, return a `Result` | Contain business rules |
| Domain modules (`src/lib`) | Permissions, transactions, status changes, events | Know about forms or pages |
| Checks (`src/lib/checks`) | Turn an ad into findings | Write findings to the database |

## Key decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Who approves | Always a person | A wrong automatic approval is the costliest mistake here |
| Fixed rules and AI | Fixed rules for "if X, then Y" checks; AI for judgement | Results are repeatable where they can be, and the product still works when the AI does not |
| Citations | Come from our rule list, never from the AI | The AI cannot invent a law |
| AI quotes | Must appear in the ad, or the finding is dropped | A reviewer can trust the highlight |
| When the AI runs | On a draft check, or in the background after submitting | A slow or failed AI call never loses a submission |
| Versions | Content is locked after submission | The approved words are the words on record |
| Audit trail | Written in the same transaction; the database blocks edits | History cannot drift from the data |
| Earlier dismissals | Shown on a new version, but the finding opens again | "No hidden fees" may be true in version 1 and false in version 2 |
| Images | Stored in Postgres, 3 MB limit | No second service to set up, and it fits Vercel's request limit |
| Evaluator access | No login; a role switcher | Every role can be tried in seconds |
| Rules | One list in code, changed by pull request | Quick and reviewable; an admin screen can come later |

## The free AI model

**Choice: the Gemini API free tier.** Model `gemini-4-hydrogen`, falling back to `gemini-3.5-flash-lite`. Both names are environment settings, so a change needs no code.

| | Gemini free tier | Groq free plan |
| --- | --- | --- |
| Cost | Free; a December 2026 guide says no card is needed ([guide](https://relishapp.com/articles/gemini-api-free-tier)) | Free |
| Reads images | Yes | Not confirmed for the models listed |
| Limits | Google does not publish them for these models; see [AI Studio](https://aistudio.google.com/rate-limit) | [Lists 100 requests a day](https://console.groq.com/docs/rate-limits) per model |

What this means for the design:

- **Privacy.** Google may use free-tier content to improve its products, people may review it, and its [terms](https://ai.google.dev/gemini-api/terms) say not to submit confidential or personal information. The app shows "Demo: use invented ads only" on every submission form. A real company would need a paid plan.
- **Region.** The same terms do not allow the free tier to serve users in the EEA, UK or Switzerland.
- **Limits.** Results are cached by content. A daily limit in our own database stops a public URL from using up the quota. After that, checks continue with rules only and say so.
- **Quality.** We have not measured this model on compliance ads. Ticket A3 does, and the README will report the result as it is.

The model names come from Google's SDK and two December 2026 guides, not from a live call. A2 confirms them with the key first.

## Safety on a public URL

- The actor is always worked out on the server from the role cookie or the partner link. Form data never says who someone is.
- Partner queries always filter by partner id. A wrong ref and another partner's ref give the same "not found".
- Partner pages send `Referrer-Policy: no-referrer` and `noindex`, so private links do not leak.
- `/api/images/[versionId]` serves only PNG, JPEG or WebP, with `nosniff`, to staff or to the owning partner.
- Text inside an ad is material to review, never an instruction. The AI has no tools and can only return findings.
- The role switcher is not security: anyone with the URL can act as any role. The README says so.

## Setup

| Variable | From | Needed |
| --- | --- | --- |
| `DATABASE_URL` | Neon, through Vercel's storage tab | Yes |
| `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) | For the AI check only |
| `AI_MODEL`, `AI_FALLBACK_MODEL`, `AI_DAILY_LIMIT` | Defaults in code | No |

`npm run build` first runs `scripts/setup-db.ts`, which creates the tables and sample data only when the database is empty. A later run changes nothing. Two things rebuild all data: `npm run db:reset` on your own machine (refused on Vercel), and setting `RESET_DEMO_DATA` to a new value on Vercel and redeploying, which happens once per value.

## Not included

Real accounts, email sending, live web crawling, video and audio, an admin screen for rules, and full state-by-state rules.

## Main risks

| Risk | Response |
| --- | --- |
| Time | Foundation merged by 2:00 PM, lanes by 5:00 PM, freeze at 6:30 PM (Toronto). Lane E is cut first |
| Free AI is slow, limited or changed | Rules-only mode, fallback model, cache |
| Too many false alarms | A3 measures them; the dashboard shows how often each rule is dismissed |
| Five lanes conflict | Each lane owns its files; shared files change only through F1's owner |
