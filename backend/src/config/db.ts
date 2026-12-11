import dns from "dns";
import { Pool, QueryResultRow } from "pg";
import { env } from "./env";

dns.setDefaultResultOrder("ipv4first");

const useSsl =
  env.databaseUrl.includes("supabase") || env.nodeEnv === "production";

export const pool = new Pool({
  connectionString: env.databaseUrl,
  ssl: useSsl ? { rejectUnauthorized: false } : undefined,
});

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err);
});

export async function query<T extends QueryResultRow>(
  text: string,
  params?: unknown[]
) {
  return pool.query<T>(text, params);
}
