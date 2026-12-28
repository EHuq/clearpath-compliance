/** Database access. Owned by F1. Plain SQL through `pg`, always with parameters. */
import pg, { type PoolClient, type QueryResultRow } from "pg";

/** Anything that can run a query: the pool, or a client inside a transaction. */
export type Db = Pick<PoolClient, "query">;

const { builtins } = pg.types;
pg.types.setTypeParser(builtins.INT8, Number);
pg.types.setTypeParser(builtins.NUMERIC, Number);
pg.types.setTypeParser(builtins.DATE, (value) => value); // keep YYYY-MM-DD, without a time zone shift
pg.types.setTypeParser(1231 as never, (value: string) => value.slice(1, -1).split(",").filter(Boolean).map(Number)); // numeric[]

const shared = globalThis as typeof globalThis & { clearpathPool?: pg.Pool };

function pool(): pg.Pool {
  if (!shared.clearpathPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set. See .env.example.");
    shared.clearpathPool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 10_000 });
    shared.clearpathPool.on("error", (error) => console.error("Idle database connection failed", error));
  }
  return shared.clearpathPool;
}

/** The shared pool, created on first use from DATABASE_URL. */
export function db(): Db {
  return pool() as Db;
}

const camel = (name: string) => name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** Runs a query and returns rows with snake_case columns turned into camelCase keys. */
export async function rows<T extends QueryResultRow>(on: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await on.query(sql, params);
  return result.rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [camel(key), value])) as T);
}

/** Runs `work` in one transaction. Commits when it resolves, rolls back when it throws. Never call an AI model inside. */
export async function transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch((failure: Error) => { broken = failure; });
    throw error;
  } finally {
    client.release(broken);
  }
}

/** Closes the pool. For scripts only. */
export async function closeDb(): Promise<void> {
  await shared.clearpathPool?.end();
  shared.clearpathPool = undefined;
}
