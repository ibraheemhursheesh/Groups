import { and, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import { notificationActors, notifications } from "@groupss/db/schema";
import { newId } from "@groupss/shared/id";
import { userTopic } from "@groupss/shared/realtime";
import { db } from "../db";
import { publish } from "../realtime/bus";

// Likes and comments target a post; a reply targets the comment replied to.
export const POST_LIKE = "post_like";
export const POST_COMMENT = "post_comment";
export const COMMENT_REPLY = "comment_reply";

type NotificationType =
  | typeof POST_LIKE
  | typeof POST_COMMENT
  | typeof COMMENT_REPLY;

type PostActivityRef = {
  postId: string;
  actorId: string;
  recipientId: string;
};

type ActivityRef = {
  targetId: string;
  actorId: string;
  recipientId: string;
};

const onPost = ({ postId, ...rest }: PostActivityRef): ActivityRef => ({
  targetId: postId,
  ...rest,
});

/**
 * Folds one like into the recipient's single aggregation group for that post,
 * creating the group if there isn't one. There is exactly one group per post
 * for all time: a like re-opens it (marks it unread again and bumps it to the
 * top) even if the author had already read it, so five likes — whenever they
 * land — collapse into one "B, C and 3 others" line rather than a fresh
 * notification each.
 */
export function recordPostLikeNotification(ref: PostActivityRef): Promise<void> {
  return recordNotification(POST_LIKE, onPost(ref));
}

/**
 * The same aggregation as likes, in a group of its own: every comment or reply
 * on a post folds into one "B and C commented on your post" line for its
 * author. Which comment the notification points at is worked out when the feed
 * is read, so nothing about the comment is stored here.
 */
export function recordPostCommentNotification(
  ref: PostActivityRef,
): Promise<void> {
  return recordNotification(POST_COMMENT, onPost(ref));
}

/**
 * One group per comment replied to: "B and C replied to your comment" for the
 * comment's author. As with post comments, the reply it points at is worked
 * out when the feed is read.
 */
export function recordCommentReplyNotification({
  commentId,
  ...rest
}: {
  commentId: string;
  actorId: string;
  recipientId: string;
}): Promise<void> {
  return recordNotification(COMMENT_REPLY, { targetId: commentId, ...rest });
}

async function recordNotification(
  type: NotificationType,
  { targetId, actorId, recipientId }: ActivityRef,
): Promise<void> {
  // Acting on your own post or comment is not news.
  if (actorId === recipientId) return;

  const now = new Date();

  await db.transaction(async (tx) => {
    // The group is unique per (recipient, type, target), so a like always lands
    // on the same row. Clearing readAt and acknowledgedAt re-opens a group the
    // author had already seen or clicked: it counts on the badge again and shows
    // as new, and the notification accumulates across a check instead of
    // splitting into a second one.
    const [group] = await tx
      .insert(notifications)
      .values({
        id: newId(),
        recipientId,
        type,
        targetId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          notifications.recipientId,
          notifications.type,
          notifications.targetId,
        ],
        set: { updatedAt: now, readAt: null, acknowledgedAt: null },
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
      // front of the group rather than counting you a second time. The feed
      // also relies on this time being the actor's latest action: the comment
      // a notification points at is the newest one written by then.
      .onConflictDoUpdate({
        target: [notificationActors.notificationId, notificationActors.actorId],
        set: { createdAt: now },
      });
  });

  publish(userTopic(recipientId), { kind: "notifications-changed" });
}

/**
 * Takes an actor back out of the recipient's *open* (not yet seen) group when
 * they unlike. Groups the recipient has already seen are left alone — those
 * are history, and rewriting them would make a notification change under them.
 */
export function removePostLikeNotification(ref: PostActivityRef): Promise<void> {
  return removeActorFromOpenGroups(POST_LIKE, [ref.postId], ref.actorId);
}

/**
 * The comment counterpart: called once an actor has no comments left on the
 * post, under the same open-groups-only rule as likes.
 */
export function removePostCommentNotification(
  ref: PostActivityRef,
): Promise<void> {
  return removeActorFromOpenGroups(POST_COMMENT, [ref.postId], ref.actorId);
}

/**
 * The reply counterpart: called once an actor has no replies left in a thread,
 * with every comment of that thread as a possible target.
 */
export function removeCommentReplyNotifications(
  commentIds: string[],
  actorId: string,
): Promise<void> {
  return removeActorFromOpenGroups(COMMENT_REPLY, commentIds, actorId);
}

async function removeActorFromOpenGroups(
  type: NotificationType,
  targetIds: string[],
  actorId: string,
): Promise<void> {
  if (targetIds.length === 0) return;

  const openGroups = await db
    .select({
      id: notifications.id,
      recipientId: notifications.recipientId,
    })
    .from(notifications)
    .innerJoin(
      notificationActors,
      and(
        eq(notificationActors.notificationId, notifications.id),
        eq(notificationActors.actorId, actorId),
      ),
    )
    .where(
      and(
        eq(notifications.type, type),
        inArray(notifications.targetId, targetIds),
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

  for (const recipientId of new Set(openGroups.map((g) => g.recipientId))) {
    publish(userTopic(recipientId), { kind: "notifications-changed" });
  }
}

/**
 * Drops reply notifications about comments that no longer exist, read or not:
 * there is nothing left for them to point at.
 */
export async function deleteCommentReplyNotifications(
  commentIds: string[],
): Promise<void> {
  if (commentIds.length === 0) return;

  const deleted = await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.type, COMMENT_REPLY),
        inArray(notifications.targetId, commentIds),
      ),
    )
    .returning({ recipientId: notifications.recipientId });

  for (const recipientId of new Set(deleted.map((d) => d.recipientId))) {
    publish(userTopic(recipientId), { kind: "notifications-changed" });
  }
}
