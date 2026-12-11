import { and, eq, inArray, lte, ne, sql } from "drizzle-orm";
import { posts, postViews } from "@groupss/db/schema";
import { VIEW_COOLDOWN_MS } from "@groupss/shared/views";
import { db } from "../db";
import type { Viewer } from "../http";
import { announceViewCounts } from "../realtime/view-counts";

/** The most posts one request may mark seen — a few feed pages' worth. */
export const MAX_VIEWS_PER_REQUEST = 100;

/**
 * Counts a view by `viewer` of each post, unless their last counted view of it
 * was less than {@link VIEW_COOLDOWN_MS} ago. Their own post, or one that isn't
 * approved (still pending, or not there at all), is skipped without complaint:
 * the browser reports what was on screen, and none of those is worth an error.
 *
 * One statement: the upsert reports the pairs it wrote — a first view, or one
 * past the cooldown — and only those move `view_count`. Racing requests for one
 * pair contend on its row, and the later one finds the cooldown freshly
 * restarted, so a burst of reports can't count one sighting twice.
 *
 * The totals it moved go out live to each post's group, so the viewer's own
 * view shows up for them too.
 */
export async function recordPostViews(
  viewer: Viewer,
  postIds: string[],
): Promise<void> {
  const ids = [...new Set(postIds)].slice(0, MAX_VIEWS_PER_REQUEST);
  if (ids.length === 0) return;

  const recorded = db.$with("recorded").as(
    db
      .insert(postViews)
      .select(
        db
          .select({
            postId: posts.id,
            userId: sql<string>`${viewer.id}::text`.as("user_id"),
            viewedAt: sql<Date>`now()`.as("viewed_at"),
          })
          .from(posts)
          .where(
            and(
              inArray(posts.id, ids),
              eq(posts.status, "approved"),
              ne(posts.userId, viewer.id),
            ),
          )
          // The same viewer's overlapping batches then claim their rows in
          // one order and can't deadlock on each other.
          .orderBy(posts.id),
      )
      // Seen before: count it again only once the cooldown is over, and
      // restart the cooldown from now. Within it, nothing is written and
      // nothing comes back.
      .onConflictDoUpdate({
        target: [postViews.postId, postViews.userId],
        set: { viewedAt: sql`excluded.viewed_at` },
        setWhere: lte(
          postViews.viewedAt,
          sql`now() - make_interval(secs => ${VIEW_COOLDOWN_MS / 1000})`,
        ),
      })
      .returning({ postId: postViews.postId }),
  );

  // Everyone viewing a page of the feed bumps the same few posts at once, so
  // the rows are locked in id order: two batches that share posts then queue
  // behind each other instead of deadlocking.
  const toBump = db
    .select({ id: posts.id })
    .from(posts)
    .where(inArray(posts.id, db.select({ id: recorded.postId }).from(recorded)))
    .orderBy(posts.id)
    .for("update");

  const totals = await db
    .with(recorded)
    .update(posts)
    .set({ viewCount: sql`${posts.viewCount} + 1` })
    .where(inArray(posts.id, toBump))
    .returning({
      postId: posts.id,
      groupId: posts.groupId,
      viewCount: posts.viewCount,
    });

  announceViewCounts(totals);
}
