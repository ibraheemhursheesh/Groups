import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * One pool per process. The API is long-lived, so it holds its connections
 * open rather than opening one per request — point DATABASE_URL at Supabase's
 * direct or session-mode connection (port 5432), not the transaction pooler
 * (6543), which is built for short-lived serverless clients.
 */
export function createDb(connectionString: string) {
  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false }, // required for Supabase
  });
  return { db: drizzle({ client: pool }), pool };
}

export type Database = ReturnType<typeof createDb>["db"];
