import { and, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import { notificationActors, notifications } from "@groupss/db/schema";
import { newId } from "@groupss/shared/id";
import { userTopic } from "@groupss/shared/realtime";
import { db } from "../db";
import { publish } from "../realtime/bus";

export const POST_LIKE = "post_like";

type LikeRef = {
  postId: string;
  actorId: string;
  recipientId: string;
};

/**
 * Folds one like into the recipient's single aggregation group for that post,
 * creating the group if there isn't one. There is exactly one group per post
 * for all time: a like re-opens it (marks it unread again and bumps it to the
 * top) even if the author had already read it, so five likes — whenever they
 * land — collapse into one "B, C and 3 others" line rather than a fresh
 * notification each.
 */
export async function recordPostLikeNotification({
  postId,
  actorId,
  recipientId,
}: LikeRef): Promise<void> {
  // Liking your own post is not news.
  if (actorId === recipientId) return;

  const now = new Date();

  await db.transaction(async (tx) => {
    // The group is unique per (recipient, type, target), so a like always lands
    // on the same row. Clearing readAt re-opens a group the author had already
    // read, which is what makes the notification accumulate across a check
    // instead of splitting into a second one.
    const [group] = await tx
      .insert(notifications)
      .values({
        id: newId(),
        recipientId,
        type: POST_LIKE,
        targetId: postId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          notifications.recipientId,
          notifications.type,
          notifications.targetId,
        ],
        set: { updatedAt: now, readAt: null },
      })
      .returning({ id: notifications.id });

    await tx
      .insert(notificationActors)
      .values({
        id: newId(),
        notificationId: group.id,
        actorId,
        createdAt: now,
      })
      // Unliking and liking again moves you to the front of the group rather
      // than counting you a second time.
      .onConflictDoUpdate({
        target: [notificationActors.notificationId, notificationActors.actorId],
        set: { createdAt: now },
      });
  });

  publish(userTopic(recipientId), { kind: "notifications-changed" });
}

/**
 * Takes an actor back out of the recipient's *open* group when they unlike.
 * Groups the recipient already read are left alone — those are history, and
 * rewriting them would make an already-seen notification change under them.
 */
export async function removePostLikeNotification({
  postId,
  actorId,
  recipientId,
}: LikeRef): Promise<void> {
  if (actorId === recipientId) return;

  const openGroups = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.recipientId, recipientId),
        eq(notifications.type, POST_LIKE),
        eq(notifications.targetId, postId),
        isNull(notifications.readAt),
      ),
    );

  if (openGroups.length === 0) return;
  const groupIds = openGroups.map((g) => g.id);

  await db.transaction(async (tx) => {
    await tx
      .delete(notificationActors)
      .where(
        and(
          inArray(notificationActors.notificationId, groupIds),
          eq(notificationActors.actorId, actorId),
        ),
      );

    // A group whose last actor just left has nothing left to say.
    await tx.delete(notifications).where(
      and(
        inArray(notifications.id, groupIds),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(notificationActors)
            .where(eq(notificationActors.notificationId, notifications.id)),
        ),
      ),
    );
  });

  publish(userTopic(recipientId), { kind: "notifications-changed" });
}
