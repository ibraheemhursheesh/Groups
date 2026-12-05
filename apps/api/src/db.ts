import { createDb } from "@groupss/db";
import { env } from "./env";

// `pg` connects lazily, so creating the pool here costs nothing until the first
// query — which also keeps importing this module free in tests.
export const { db, pool } = createDb(env.DATABASE_URL);
