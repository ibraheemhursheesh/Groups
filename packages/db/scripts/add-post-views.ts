/**
 * Adds post views: `post_views`, one row per person per post they've seen, and
 * `posts.view_count`, the running total the feed reads. Every existing post
 * starts at zero views.
 *
 * Adding a column with a constant default is a metadata-only change, so this
 * does not rewrite `posts`.
 *
 * Run from apps/api, whose .env holds DATABASE_URL:
 *   npx tsx ../../packages/db/scripts/add-post-views.ts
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
  await client.query("begin");

  try {
    await client.query(`
      alter table public.posts
        add column if not exists view_count integer not null default 0
    `);

    await client.query(`
      create table if not exists public.post_views (
        post_id text not null
          references public.posts (id) on delete cascade,
        user_id text not null
          references public."user" (id) on delete cascade,
        viewed_at timestamptz(6) not null,
        constraint post_views_pkey primary key (post_id, user_id)
      )
    `);

    await client.query("commit");
    console.log("posts.view_count and post_views are in place");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
