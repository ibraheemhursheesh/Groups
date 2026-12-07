/**
 * Adds `notifications.acknowledged_at`: when the recipient clicked the
 * notification. It sits beside `read_at`, which now only means "seen" — the
 * badge stops counting a group once you open your notifications, but the row
 * keeps its "new" treatment until you click it.
 *
 * Groups already read when the column arrives are stamped acknowledged at the
 * same moment, so the existing history doesn't all light up as new. That only
 * happens on the run that adds the column; re-running never touches data.
 *
 * Run from apps/api, whose .env holds DATABASE_URL:
 *   npx tsx ../../packages/db/scripts/add-notification-acknowledged.ts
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
    const existing = await client.query(`
      select 1
        from information_schema.columns
       where table_schema = 'public'
         and table_name = 'notifications'
         and column_name = 'acknowledged_at'
    `);

    if (existing.rowCount === 0) {
      await client.query(`
        alter table public.notifications
          add column acknowledged_at timestamptz
      `);
      const backfilled = await client.query(`
        update public.notifications
           set acknowledged_at = read_at
         where read_at is not null
      `);
      console.log(
        `notifications.acknowledged_at added; ${backfilled.rowCount} read groups marked acknowledged`,
      );
    } else {
      console.log("notifications.acknowledged_at already present");
    }

    await client.query("commit");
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
