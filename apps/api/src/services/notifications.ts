import { and, count, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  comments,
  notificationActors,
  notifications,
  posts,
  user,
} from "@groupss/db/schema";
import type {
  NotificationFeed,
  NotificationItem,
} from "@groupss/shared/api-types";
import {
  describeCommentReply,
  describePostComment,
  describePostLike,
  MAX_NAMED_ACTORS,
} from "@groupss/shared/notifications-format";
import { userTopic } from "@groupss/shared/realtime";
import { db } from "../db";
import type { Viewer } from "../http";
import { COMMENT_REPLY, POST_COMMENT, POST_LIKE } from "../lib/notifications";
import { publish } from "../realtime/bus";

const FEED_LIMIT = 20;
// Short, Facebook-style: the preview runs on after the sentence, in quotes.
const PREVIEW_LENGTH = 40;

// The comment a reply notification is about. The join only matches reply
// groups: everything else targets a post, never a comment.
const targetComment = alias(comments, "target_comment");
const targetCommentJoin = and(
  eq(notifications.type, COMMENT_REPLY),
  eq(targetComment.id, notifications.targetId),
);
// The post a group is about: the target itself, or the replied-to comment's.
const targetPostJoin = eq(
  posts.id,
  sql`coalesce(${targetComment.postId}, ${notifications.targetId})`,
);
// The comment a comment or reply notification points at (see getNotifications).
const pointedComment = alias(comments, "pointed_comment");

/**
 * The recipient's aggregation groups, newest activity first, already collapsed
 * into display text. This is the only way notification content reaches the
 * browser — the SSE channel just says "re-read me".
 */
export async function getNotifications(
  viewer: Viewer | null,
): Promise<NotificationFeed> {
  if (!viewer) return { items: [], unreadCount: 0 };

  const recipientId = viewer.id;

  // Joining posts does double duty: it supplies the preview and it drops groups
  // whose post has since been deleted, so a dead group can't occupy one of the
  // feed's slots. Likes and comments target the post itself; a reply targets a
  // comment, which leads to the post — and a deleted comment leads nowhere, so
  // its group drops out the same way.
  const [groups, [unread]] = await Promise.all([
    db
      .select({
        id: notifications.id,
        type: notifications.type,
        targetId: notifications.targetId,
        updatedAt: notifications.updatedAt,
        acknowledgedAt: notifications.acknowledgedAt,
        postId: posts.id,
        postContent: posts.content,
        postGroupId: posts.groupId,
        targetCommentContent: targetComment.content,
      })
      .from(notifications)
      .leftJoin(targetComment, targetCommentJoin)
      .innerJoin(posts, targetPostJoin)
      .where(eq(notifications.recipientId, recipientId))
      .orderBy(desc(notifications.updatedAt))
      .limit(FEED_LIMIT),
    db
      .select({ value: count() })
      .from(notifications)
      .leftJoin(targetComment, targetCommentJoin)
      .innerJoin(posts, targetPostJoin)
      .where(
        and(
          eq(notifications.recipientId, recipientId),
          isNull(notifications.readAt),
        ),
      ),
  ]);

  if (groups.length === 0) {
    return { items: [], unreadCount: 0 };
  }

  const groupIds = groups.map((g) => g.id);

  // One pass over the actors: `row_number` picks the few we name, and the
  // `count(*)` window carries the group's real size so "and N others" is right
  // without a second aggregate query.
  const ranked = db.$with("ranked_actors").as(
    db
      .select({
        notificationId: notificationActors.notificationId,
        name: user.name,
        image: user.image,
        rank: sql<string>`row_number() over (
          partition by ${notificationActors.notificationId}
          order by ${notificationActors.createdAt} desc
        )`.as("rank"),
        total: sql<string>`count(*) over (
          partition by ${notificationActors.notificationId}
        )`.as("total"),
      })
      .from(notificationActors)
      .innerJoin(user, eq(user.id, notificationActors.actorId))
      .where(inArray(notificationActors.notificationId, groupIds)),
  );

  // Comment and reply notifications point at the newest comment the group is
  // about. An actor's row is stamped when they last joined the group, just
  // after their comment was written, so each actor's newest comment in the
  // right place *as of that stamp* is the one that put them there, and a later
  // comment of theirs elsewhere in the thread can't take its place. The newest
  // of those across the group's actors is the one to show.
  const pointedGroupIds = groups
    .filter((g) => g.type === POST_COMMENT || g.type === COMMENT_REPLY)
    .map((g) => g.id);

  const [actorRows, pointedComments] = await Promise.all([
    db
      .with(ranked)
      .select()
      .from(ranked)
      .where(lte(ranked.rank, sql`${MAX_NAMED_ACTORS}`))
      .orderBy(ranked.notificationId, ranked.rank),
    pointedGroupIds.length > 0
      ? db
          .selectDistinctOn([notificationActors.notificationId], {
            notificationId: notificationActors.notificationId,
            id: pointedComment.id,
            parentId: pointedComment.parentId,
          })
          .from(notificationActors)
          .innerJoin(
            notifications,
            eq(notifications.id, notificationActors.notificationId),
          )
          .leftJoin(targetComment, targetCommentJoin)
          .innerJoin(
            pointedComment,
            and(
              eq(pointedComment.userId, notificationActors.actorId),
              lte(pointedComment.createdAt, notificationActors.createdAt),
              or(
                // Anywhere on the post…
                and(
                  eq(notifications.type, POST_COMMENT),
                  eq(pointedComment.postId, notifications.targetId),
                ),
                // …or among the replies in the replied-to comment's thread
                // (threads are one level deep, so that is the top-level
                // comment's replies even when the target is itself a reply).
                and(
                  eq(notifications.type, COMMENT_REPLY),
                  eq(
                    pointedComment.parentId,
                    sql`coalesce(${targetComment.parentId}, ${targetComment.id})`,
                  ),
                ),
              ),
            ),
          )
          .where(inArray(notificationActors.notificationId, pointedGroupIds))
          .orderBy(
            notificationActors.notificationId,
            desc(pointedComment.createdAt),
          )
      : [],
  ]);

  const pointedCommentByGroup = new Map(
    pointedComments.map((c) => [c.notificationId, c]),
  );

  const actorsByGroup = new Map<
    string,
    { names: string[]; images: (string | null)[]; total: number }
  >();
  for (const row of actorRows) {
    let entry = actorsByGroup.get(row.notificationId);
    if (!entry) {
      entry = { names: [], images: [], total: Number(row.total) };
      actorsByGroup.set(row.notificationId, entry);
    }
    entry.names.push(row.name);
    entry.images.push(row.image);
  }

  const items: NotificationItem[] = [];
  for (const group of groups) {
    const actors = actorsByGroup.get(group.id);
    // A group with no actors left is mid-cleanup; nothing to render.
    if (!actors || actors.total === 0) continue;

    const text =
      group.type === POST_LIKE
        ? describePostLike(actors.names, actors.total)
        : group.type === POST_COMMENT
          ? describePostComment(actors.names, actors.total)
          : group.type === COMMENT_REPLY
            ? describeCommentReply(actors.names, actors.total)
            : "";
    if (!text) continue;

    const comment = pointedCommentByGroup.get(group.id);
    // A reply notification previews the comment that was replied to — the
    // recipient's own words — rather than the post.
    const preview =
      group.type === COMMENT_REPLY
        ? (group.targetCommentContent ?? "")
        : group.postContent;

    items.push({
      id: group.id,
      type: group.type,
      text,
      postId: group.postId,
      groupId: group.postGroupId,
      postPreview:
        preview.length > PREVIEW_LENGTH
          ? `${preview.slice(0, PREVIEW_LENGTH).trimEnd()}…`
          : preview,
      commentId: comment?.id ?? null,
      commentParentId: comment?.parentId ?? null,
      actorNames: actors.names.slice(0, MAX_NAMED_ACTORS),
      actorImages: actors.images,
      actorCount: actors.total,
      acknowledged: group.acknowledgedAt !== null,
      updatedAt: group.updatedAt,
    });
  }

  return { items, unreadCount: Number(unread?.value ?? 0) };
}

/**
 * Marks every unseen group seen, which clears the badge. It does not touch the
 * "new" treatment of each row — that waits for {@link acknowledgeNotification}
 * — and it doesn't end the group's life either: a later like re-opens the same
 * group, so the author keeps accumulating likes on one notification instead of
 * getting a fresh one after each check.
 */
export async function markNotificationsRead(viewer: Viewer): Promise<void> {
  const recipientId = viewer.id;

  const closed = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.recipientId, recipientId),
        isNull(notifications.readAt),
      ),
    )
    .returning({ id: notifications.id });

  // Other tabs are looking at the same badge.
  if (closed.length > 0) {
    publish(userTopic(recipientId), { kind: "notifications-changed" });
  }
}

/**
 * The recipient clicked one notification: it stops showing as new. Clicking
 * implies having seen it, so it leaves the badge too if it was still on it.
 * Someone else's notification, or one already acknowledged, is a silent no-op.
 */
export async function acknowledgeNotification(
  viewer: Viewer,
  notificationId: string,
): Promise<void> {
  const recipientId = viewer.id;
  const now = new Date();

  const acknowledged = await db
    .update(notifications)
    .set({
      acknowledgedAt: now,
      readAt: sql`coalesce(${notifications.readAt}, ${now})`,
    })
    .where(
      and(
        eq(notifications.id, notificationId),
        eq(notifications.recipientId, recipientId),
        isNull(notifications.acknowledgedAt),
      ),
    )
    .returning({ id: notifications.id });

  if (acknowledged.length > 0) {
    publish(userTopic(recipientId), { kind: "notifications-changed" });
  }
}
