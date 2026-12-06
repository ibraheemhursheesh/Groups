import { and, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import { notificationActors, notifications } from "@groupss/db/schema";
import { newId } from "@groupss/shared/id";
import { userTopic } from "@groupss/shared/realtime";
import { db } from "../db";
import { publish } from "../realtime/bus";

export const POST_LIKE = "post_like";
export const POST_COMMENT = "post_comment";

type PostNotificationType = typeof POST_LIKE | typeof POST_COMMENT;

type PostActivityRef = {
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
export function recordPostLikeNotification(ref: PostActivityRef): Promise<void> {
  return recordPostNotification(POST_LIKE, ref);
}

/**
 * The same aggregation as likes, in a group of its own: every comment or reply
 * on a post folds into one "B and C commented on your post" line for its
 * author. Which comment the notification points at is worked out when the feed
 * is read (the newest one), so nothing about the comment is stored here.
 */
export function recordPostCommentNotification(
  ref: PostActivityRef,
): Promise<void> {
  return recordPostNotification(POST_COMMENT, ref);
}

async function recordPostNotification(
  type: PostNotificationType,
  { postId, actorId, recipientId }: PostActivityRef,
): Promise<void> {
  // Acting on your own post is not news.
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
        type,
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
      // Acting again (unliking and liking, a second comment) moves you to the
      // front of the group rather than counting you a second time.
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
export function removePostLikeNotification(ref: PostActivityRef): Promise<void> {
  return removePostNotification(POST_LIKE, ref);
}

/**
 * The comment counterpart: called once an actor has no comments left on the
 * post, under the same open-groups-only rule as likes.
 */
export function removePostCommentNotification(
  ref: PostActivityRef,
): Promise<void> {
  return removePostNotification(POST_COMMENT, ref);
}

async function removePostNotification(
  type: PostNotificationType,
  { postId, actorId, recipientId }: PostActivityRef,
): Promise<void> {
  if (actorId === recipientId) return;

  const openGroups = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.recipientId, recipientId),
        eq(notifications.type, type),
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
