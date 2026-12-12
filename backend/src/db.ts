import { Pool } from "pg";
import type { PoolClient, QueryResult } from "pg";
import { databaseUrl } from "./config";

// The app keeps working without a database (in-memory only), but nothing is saved.
// With the Docker database running, every event and stock change is stored.
const pool = new Pool({
  connectionString: databaseUrl,
  max: 5,
  connectionTimeoutMillis: 2000,
});

pool.on("error", (error) => console.warn("Database pool error:", error.message));

let ready = false;

export async function initDb(): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    ready = true;
    console.log("Database: connected");
  } catch (error) {
    ready = false;
    console.warn(
      `Database: NOT connected (${(error as Error).message}). ` +
      "Running in memory only. Start it with: docker compose up -d"
    );
  }
  return ready;
}

export const isDbReady = () => ready;

// Run one query. Returns null (and logs) instead of throwing, so a database
// problem can never crash the live event feed.
export async function query(text: string, params: unknown[] = []): Promise<QueryResult | null> {
  if (!ready) return null;
  try {
    return await pool.query(text, params);
  } catch (error) {
    console.warn("Database query failed:", (error as Error).message);
    return null;
  }
}

// Run several statements as one all-or-nothing unit.
export async function transaction(work: (client: PoolClient) => Promise<void>): Promise<boolean> {
  if (!ready) return false;
  const client = await pool.connect().catch(() => null);
  if (!client) return false;
  try {
    await client.query("BEGIN");
    await work(client);
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.warn("Database transaction failed:", (error as Error).message);
    return false;
  } finally {
    client.release();
  }
}
