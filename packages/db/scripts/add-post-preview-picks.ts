/**
 * Adds `posts.preview_picked_at`: when a group's admin picked the post to show
 * people previewing the group before they join (the drawer on the home page's
 * Discover tab). Null means not picked, which is every existing post.
 *
 * The partial index holds only picked posts, so it stays tiny; it serves a
 * group's preview and the home page's per-group counts.
 *
 * Run from apps/api, whose .env holds DATABASE_URL:
 *   npx tsx ../../packages/db/scripts/add-post-preview-picks.ts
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
        add column if not exists preview_picked_at timestamptz
    `);

    await client.query(`
      create index if not exists posts_group_id_preview_picked_at_idx
        on public.posts (group_id, preview_picked_at)
        where preview_picked_at is not null
    `);

    await client.query("commit");
    console.log("posts.preview_picked_at and its index are in place");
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
