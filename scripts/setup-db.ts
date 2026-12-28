/**
 * Creates the tables and sample data when the database is empty. Changes nothing otherwise.
 *   --reset                 rebuild everything (refused on Vercel)
 *   RESET_DEMO_DATA=<text>  on Vercel, rebuild once for each new value
 */
import { readFile } from "node:fs/promises";
import { closeDb, db, rows } from "../src/lib/core/db";
import { seed } from "./seed";

async function main() {
  const reset = process.argv.includes("--reset");
  if (reset && process.env.VERCEL) throw new Error("--reset is not allowed on Vercel. Use RESET_DEMO_DATA.");

  const [{ found }] = await rows<{ found: boolean }>(db(), "SELECT to_regclass('public.meta') IS NOT NULL AS found");
  const token = process.env.RESET_DEMO_DATA ?? "";
  const applied = found ? (await rows<{ value: string }>(db(), "SELECT value FROM meta WHERE key = 'reset'"))[0]?.value ?? "" : "";
  if (found && !reset && (token === "" || token === applied)) {
    console.log("Database is already set up. Nothing changed.");
    return;
  }
  await db().query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await db().query(await readFile("scripts/schema.sql", "utf8"));
  await seed();
  await db().query("INSERT INTO meta (key, value) VALUES ('reset', $1)", [token]);
  console.log("Created tables and sample data.");
}

main().then(closeDb, async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await closeDb();
  process.exitCode = 1;
});
