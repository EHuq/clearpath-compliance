/** Shared types. Owned by F1. Lanes import these and never redefine them. */
import { z } from "zod";

export const PRODUCTS = ["personal_loan", "credit_card", "mortgage_prequal"] as const;
export const CHANNELS = ["web", "email", "sms", "social", "search", "display", "direct_mail", "affiliate_page"] as const;
export const ASSET_STATUSES = ["in_review", "changes_requested", "approved", "needs_rereview", "withdrawn"] as const;
export const SEVERITIES = ["high", "medium", "low"] as const;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export type Product = (typeof PRODUCTS)[number];
export type Channel = (typeof CHANNELS)[number];
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type ImageType = (typeof IMAGE_TYPES)[number];
export type Source = "internal" | "affiliate";
export type CheckStatus = "pending" | "complete" | "rules_only";
export type Decision = "open" | "accepted" | "dismissed";
export type Location = "body" | "disclosures" | "image" | "whole";

/** Who is acting. Always resolved on the server, never read from form data. */
export type StaffRole = "marketer" | "reviewer" | "lead";
export type Actor =
  | { kind: "staff"; id: string; name: string; role: StaffRole }
  | { kind: "partner"; partnerId: number; name: string }
  | { kind: "system"; name: "ClearPath" };

export interface UploadedImage { data: Buffer; type: ImageType }

/** Browser forms send line breaks as \r\n. Stored text uses \n, so quotes match and an unchanged revision is recognised. */
const multiline = () => z.string().overwrite((text) => text.replace(/\r\n?/g, "\n")).trim();

/** Text fields of a version. Used for drafts, first submissions and revisions. */
export const contentSchema = z.object({
  body: multiline().min(1, "Add the ad copy.").max(20_000),
  disclosures: multiline().max(20_000).default(""),
});
export const submissionSchema = contentSchema.extend({
  title: z.string().trim().min(3, "Give the ad a title.").max(140),
  product: z.enum(PRODUCTS),
  channel: z.enum(CHANNELS),
  launchDate: z.iso.date("Choose a launch date."),
  /** For the reviewer: proof for a claim, or why a finding is wrong. Kept as the change note of version 1. */
  note: multiline().max(500, "Use 500 characters or fewer.").optional(),
});
export const revisionSchema = contentSchema.extend({
  changeNote: z.string().trim().min(3, "Say what you changed.").max(500),
});
/** A reviewer's own changes. The note is optional, because the changed words are shown. */
export const editSchema = contentSchema.extend({ changeNote: z.string().trim().max(500).default("") });
export type EditInput = z.infer<typeof editSchema>;
export type SubmissionInput = z.infer<typeof submissionSchema> & { image?: UploadedImage };
/** keepImage: true carries the previous version's image forward. */
export type RevisionInput = z.infer<typeof revisionSchema> & { image?: UploadedImage; keepImage: boolean };

export interface Asset {
  id: number;
  ref: string; // "CP-1001", from assetRef(id)
  title: string;
  product: Product;
  channel: Channel;
  source: Source; // affiliate when partnerId is set
  partnerId: number | null;
  partnerName: string | null;
  submitterName: string;
  launchDate: string; // YYYY-MM-DD
  status: AssetStatus;
  assignedTo: string | null;
  submittedAt: Date;
  queuedAt: Date;
  approvedAt: Date | null;
}

export interface Version {
  id: number;
  assetId: number;
  number: number;
  body: string;
  disclosures: string;
  hasImage: boolean; // bytes are served by /api/images/[versionId], never loaded in lists
  changeNote: string;
  checkStatus: CheckStatus;
  checkNote: string | null;
  checkStartedAt: Date;
  createdBy: string;
  byReviewer: boolean; // edited during review, not sent by the submitter
  createdAt: Date;
}

/** What a check produces, before it is saved. */
export interface NewFinding {
  ruleId: string;
  origin: "rule" | "ai";
  severity: Severity;
  location: Location;
  quote: string;
  explanation: string;
  suggestedFix: string;
}
export interface Finding extends NewFinding {
  id: number;
  versionId: number;
  decision: Decision;
  decisionReason: string | null;
  decidedBy: string | null;
  decidedAt: Date | null;
  /** Set when the same problem was dismissed on an earlier version. */
  prior: { reason: string; by: string; versionNumber: number } | null;
}

export interface Rate {
  id: string;
  product: Product;
  label: string;
  percents: number[];
  display: string;
  updatedBy: string;
  updatedAt: Date;
}

/** Everything a check may look at. Pure data, so checks are easy to test. */
export interface CheckInput {
  product: Product;
  channel: Channel;
  source: Source;
  body: string;
  disclosures: string;
  rates: Rate[]; // only rates for this product
  image?: UploadedImage; // used by the AI check only
}

export type EventType =
  | "submitted" | "revised" | "edited" | "check_completed" | "check_failed"
  | "assigned" | "finding_accepted" | "finding_dismissed" | "finding_reopened"
  | "changes_requested" | "approved" | "withdrawn"
  | "rate_changed" | "rereview_opened" | "partner_added" | "partner_link_replaced";

export interface AuditEvent {
  id: number;
  assetId: number | null;
  assetRef: string | null;
  assetTitle: string | null;
  versionId: number | null;
  actorKind: Actor["kind"];
  actorName: string;
  actorRole: string;
  type: EventType;
  detail: Record<string, unknown>;
  createdAt: Date;
}

/** Returned by every server action, so forms can show a clear message. */
export type Result<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fields?: Record<string, string> };
