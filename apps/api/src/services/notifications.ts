import { and, count, desc, eq, inArray, isNull, lte, ne, sql } from "drizzle-orm";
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
  describePostComment,
  describePostLike,
  MAX_NAMED_ACTORS,
} from "@groupss/shared/notifications-format";
import { userTopic } from "@groupss/shared/realtime";
import { db } from "../db";
import type { Viewer } from "../http";
import { POST_COMMENT, POST_LIKE } from "../lib/notifications";
import { publish } from "../realtime/bus";

const FEED_LIMIT = 20;
const PREVIEW_LENGTH = 90;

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
  // feed's slots. Every notification type targets a post today; a type that
  // targets something else will need this join split per type.
  const [groups, [unread]] = await Promise.all([
    db
      .select({
        id: notifications.id,
        type: notifications.type,
        targetId: notifications.targetId,
        updatedAt: notifications.updatedAt,
        readAt: notifications.readAt,
        postContent: posts.content,
        postGroupId: posts.groupId,
      })
      .from(notifications)
      .innerJoin(posts, eq(posts.id, notifications.targetId))
      .where(eq(notifications.recipientId, recipientId))
      .orderBy(desc(notifications.updatedAt))
      .limit(FEED_LIMIT),
    db
      .select({ value: count() })
      .from(notifications)
      .innerJoin(posts, eq(posts.id, notifications.targetId))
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

  // A comment notification points at the newest comment on its post. Every
  // commenter other than the author is an actor in the group, so "newest
  // comment not by the author" is the newest comment the group is about.
  const commentedPostIds = groups
    .filter((g) => g.type === POST_COMMENT)
    .map((g) => g.targetId);

  const [actorRows, latestComments] = await Promise.all([
    db
      .with(ranked)
      .select()
      .from(ranked)
      .where(lte(ranked.rank, sql`${MAX_NAMED_ACTORS}`))
      .orderBy(ranked.notificationId, ranked.rank),
    commentedPostIds.length > 0
      ? db
          .selectDistinctOn([comments.postId], {
            postId: comments.postId,
            id: comments.id,
            parentId: comments.parentId,
          })
          .from(comments)
          .where(
            and(
              inArray(comments.postId, commentedPostIds),
              ne(comments.userId, recipientId),
            ),
          )
          .orderBy(comments.postId, desc(comments.createdAt))
      : [],
  ]);

  const latestCommentByPost = new Map(
    latestComments.map((c) => [c.postId, c]),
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
          : "";
    if (!text) continue;

    const comment =
      group.type === POST_COMMENT
        ? latestCommentByPost.get(group.targetId)
        : undefined;

    items.push({
      id: group.id,
      type: group.type,
      text,
      postId: group.targetId,
      groupId: group.postGroupId,
      postPreview:
        group.postContent.length > PREVIEW_LENGTH
          ? `${group.postContent.slice(0, PREVIEW_LENGTH).trimEnd()}…`
          : group.postContent,
      commentId: comment?.id ?? null,
      commentParentId: comment?.parentId ?? null,
      actorImages: actors.images,
      actorCount: actors.total,
      read: group.readAt !== null,
      updatedAt: group.updatedAt,
    });
  }

  return { items, unreadCount: Number(unread?.value ?? 0) };
}

/**
 * Marks every open group read, which clears the badge. Unlike before, this no
 * longer ends the group's life: a later like re-opens the same group (see
 * {@link recordPostLikeNotification}), so the author keeps accumulating likes on
 * one notification instead of getting a fresh one after each check.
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
