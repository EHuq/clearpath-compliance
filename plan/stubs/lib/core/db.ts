/** Database access. Owned by F1. Plain SQL through `pg`, always with parameters. */
import type { PoolClient, QueryResultRow } from "pg";

/** Anything that can run a query: the pool, or a client inside a transaction. */
export type Db = Pick<PoolClient, "query">;

/**
 * Returns the shared pool, created on first use from DATABASE_URL.
 * Kept on globalThis so dev reloads do not leak connections. Max 5 per instance.
 * Throws a clear message if DATABASE_URL is missing.
 */
export function db(): Db { throw new Error("F1"); }

/** Runs a query and returns rows with snake_case columns turned into camelCase keys. */
export async function rows<T extends QueryResultRow>(on: Db, sql: string, params?: unknown[]): Promise<T[]> { throw new Error("F1"); }

/** Runs `work` in one transaction. Commits when it resolves, rolls back when it throws. Never call an AI model inside. */
export async function transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> { throw new Error("F1"); }
