/** Helpers for database tests. Owned by F1. */
import { readFile } from "node:fs/promises";
import { STAFF } from "./actors";
import { db } from "./db";
import type { Actor, SubmissionInput } from "./types";

/** Rebuilds an empty schema. Refuses to touch a database whose name does not end in "_test". */
export async function resetDatabase(): Promise<void> {
  if (!new URL(process.env.DATABASE_URL ?? "").pathname.endsWith("_test")) throw new Error("resetDatabase only runs on a _test database.");
  await db().query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await db().query(await readFile("scripts/schema.sql", "utf8"));
}

export function staff(id: "maya" | "priya" | "daniel" | "ruth"): Actor {
  return { kind: "staff", ...STAFF.find((person) => person.id === id)! };
}

/** Adds a partner and returns it as an actor. */
export async function testPartner(name: string): Promise<Extract<Actor, { kind: "partner" }>> {
  const { rows } = await db().query("INSERT INTO partners (name, contact_email, access_token) VALUES ($1, 'team@partner.example', $2) RETURNING id", [name, name.padEnd(43, "x")]);
  return { kind: "partner", partnerId: rows[0].id, name };
}

export const sampleAd: SubmissionInput = {
  title: "Spring loan email", product: "personal_loan", channel: "web", launchDate: "2027-01-15",
  body: "See if you prequalify in minutes.", disclosures: "Prequalification is not a commitment to lend.",
};
