/**
 * Adds `comments.images`: the public URLs of a comment's attached images,
 * stored as a JSON array the same way `posts.images` is. Null on a comment
 * without images, which is every comment written before this.
 *
 * Run from apps/api, whose .env holds DATABASE_URL:
 *   npx tsx ../../packages/db/scripts/add-comment-images.ts
 * Idempotent — safe to re-run per environment.
 */
import "dotenv/config";
import { Client } from "pg";

const url = process.env.DATABASE_URL!;
const needsSsl = /supabase|amazonaws|neon\.tech/.test(url);

const client = new Client({
  connectionString: url,
  ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
});

async function main() {
  await client.connect();

  try {
    await client.query(`
      alter table public.comments
        add column if not exists images text
    `);
    console.log("comments.images ready");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
