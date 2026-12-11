import { and, count, eq, inArray, isNull, or } from "drizzle-orm";
import { commentLikes, comments, likes, posts, user } from "@groupss/db/schema";
import type {
  CommentItem,
  EditCommentResult,
  LikeResult,
  PostPageData,
} from "@groupss/shared/api-types";
import { MAX_COMMENT_IMAGES } from "@groupss/shared/comments";
import { newId } from "@groupss/shared/id";
import { parseLinkPreview } from "@groupss/shared/links";
import { parseVideos } from "@groupss/shared/media";
import { userTopic } from "@groupss/shared/realtime";
import { db } from "../db";
import { fail, type Viewer } from "../http";
import {
  deleteCommentReplyNotifications,
  recordCommentReplyNotification,
  recordPostCommentNotification,
  removeCommentReplyNotifications,
  removePostCommentNotification,
} from "../lib/notifications";
import { loadPollResults } from "../lib/polls";
import { parseImages } from "../lib/posts";
import { extensionOf, removeStoredFiles, uploadPublicFile } from "../lib/storage";
import { publish } from "../realtime/bus";
import { getLikeCount } from "./groups";

const commentColumns = {
  id: comments.id,
  postId: comments.postId,
  userId: comments.userId,
  userName: user.name,
  userHandle: user.handle,
  userImage: user.image,
  content: comments.content,
  images: comments.images,
  parentId: comments.parentId,
  createdAt: comments.createdAt,
};

type CommentRow = Omit<CommentItem, "images" | "likeCount" | "hasLiked" | "replyCount"> & {
  images: string | null;
};

function toCommentItem(
  row: CommentRow,
  counts: Pick<CommentItem, "likeCount" | "hasLiked" | "replyCount">,
): CommentItem {
  return { ...row, images: parseImages(row.images), ...counts };
}

/**
 * Everything the post page renders in one round trip: the post with its like
 * state and the post it shares (if any), the top-level comments, and the
 * viewer's own profile for the composer.
 */
export async function getPostPage(
  viewer: Viewer,
  postId: string,
): Promise<PostPageData | null> {
  const [row] = await db
    .select({
      id: posts.id,
      groupId: posts.groupId,
      userId: posts.userId,
      userName: user.name,
      userHandle: user.handle,
      userImage: user.image,
      content: posts.content,
      images: posts.images,
      videos: posts.videos,
      linkPreview: posts.linkPreview,
      poll: posts.poll,
      createdAt: posts.createdAt,
      approvedAt: posts.approvedAt,
      originalPostId: posts.originalPostId,
      previewPickedAt: posts.previewPickedAt,
      viewCount: posts.viewCount,
    })
    .from(posts)
    .leftJoin(user, eq(posts.userId, user.id))
    .where(eq(posts.id, postId));

  if (!row) return null;
  const { previewPickedAt, ...post } = row;

  const [pollResults, likeCount, [userLike], origPost, commentList, [profile]] =
    await Promise.all([
      loadPollResults([post], viewer.id),
      getLikeCount(postId),
      db
        .select({ id: likes.id })
        .from(likes)
        .where(and(eq(likes.postId, postId), eq(likes.userId, viewer.id))),
      post.originalPostId ? getOriginalPost(post.originalPostId) : null,
      getComments(viewer, postId),
      db
        .select({ image: user.image, name: user.name, handle: user.handle })
        .from(user)
        .where(eq(user.id, viewer.id)),
    ]);

  return {
    post: {
      ...post,
      images: parseImages(post.images),
      videos: parseVideos(post.videos),
      linkPreview: parseLinkPreview(post.linkPreview),
      poll: pollResults.get(post.id) ?? null,
      likeCount,
      hasLiked: !!userLike,
      commentCount: commentList.length,
      origContent: origPost?.content ?? null,
      origImages: origPost?.images ?? null,
      origVideos: origPost?.videos ?? null,
      origUserName: origPost?.userName ?? null,
      origUserImage: origPost?.userImage ?? null,
      origCreatedAt: origPost?.createdAt ?? null,
      pickedForPreview: previewPickedAt !== null,
    },
    comments: commentList,
    currentUser: {
      id: viewer.id,
      name: profile?.name ?? null,
      handle: profile?.handle ?? null,
      image: profile?.image ?? null,
    },
  };
}

async function getOriginalPost(originalPostId: string) {
  const [orig] = await db
    .select({
      id: posts.id,
      content: posts.content,
      images: posts.images,
      videos: posts.videos,
      createdAt: posts.createdAt,
      userName: user.name,
      userImage: user.image,
    })
    .from(posts)
    .leftJoin(user, eq(posts.userId, user.id))
    .where(eq(posts.id, originalPostId));

  if (!orig) return null;
  return {
    ...orig,
    images: parseImages(orig.images),
    videos: parseVideos(orig.videos),
  };
}

export async function getComments(
  viewer: Viewer,
  postId: string,
): Promise<CommentItem[]> {
  const topLevel = await db
    .select(commentColumns)
    .from(comments)
    .leftJoin(user, eq(comments.userId, user.id))
    .where(and(eq(comments.postId, postId), isNull(comments.parentId)))
    // Oldest first, so the conversation reads top to bottom; replies within a
    // thread already run the same way.
    .orderBy(comments.createdAt);

  const commentIds = topLevel.map((c) => c.id);

  const [likeCounts, userLikes, replyCounts] = await Promise.all([
    commentIds.length > 0
      ? db
          .select({ commentId: commentLikes.commentId, count: count() })
          .from(commentLikes)
          .where(inArray(commentLikes.commentId, commentIds))
          .groupBy(commentLikes.commentId)
      : [],
    commentIds.length > 0
      ? db
          .select({ commentId: commentLikes.commentId })
          .from(commentLikes)
          .where(
            and(
              eq(commentLikes.userId, viewer.id),
              inArray(commentLikes.commentId, commentIds),
            ),
          )
      : [],
    commentIds.length > 0
      ? db
          .select({ parentId: comments.parentId, count: count() })
          .from(comments)
          .where(inArray(comments.parentId, commentIds))
          .groupBy(comments.parentId)
      : [],
  ]);

  const likeCountMap = new Map(
    likeCounts.map((l) => [l.commentId, Number(l.count)]),
  );
  const userLikeSet = new Set(userLikes.map((l) => l.commentId));
  const replyCountMap = new Map(
    replyCounts.map((r) => [r.parentId!, Number(r.count)]),
  );

  return topLevel.map((c) =>
    toCommentItem(c, {
      likeCount: likeCountMap.get(c.id) ?? 0,
      hasLiked: userLikeSet.has(c.id),
      replyCount: replyCountMap.get(c.id) ?? 0,
    }),
  );
}

export async function getReplies(
  viewer: Viewer,
  parentId: string,
): Promise<CommentItem[]> {
  const replies = await db
    .select(commentColumns)
    .from(comments)
    .leftJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.parentId, parentId))
    .orderBy(comments.createdAt);

  const replyIds = replies.map((r) => r.id);

  const [likeCounts, userLikes] = await Promise.all([
    replyIds.length > 0
      ? db
          .select({ commentId: commentLikes.commentId, count: count() })
          .from(commentLikes)
          .where(inArray(commentLikes.commentId, replyIds))
          .groupBy(commentLikes.commentId)
      : [],
    replyIds.length > 0
      ? db
          .select({ commentId: commentLikes.commentId })
          .from(commentLikes)
          .where(
            and(
              eq(commentLikes.userId, viewer.id),
              inArray(commentLikes.commentId, replyIds),
            ),
          )
      : [],
  ]);

  const likeCountMap = new Map(
    likeCounts.map((l) => [l.commentId, Number(l.count)]),
  );
  const userLikeSet = new Set(userLikes.map((l) => l.commentId));

  return replies.map((r) =>
    toCommentItem(r, {
      likeCount: likeCountMap.get(r.id) ?? 0,
      hasLiked: userLikeSet.has(r.id),
      replyCount: 0,
    }),
  );
}

/**
 * Writes a comment: text, up to {@link MAX_COMMENT_IMAGES} images, or both.
 * The images are stored before the row is written, so a comment never points
 * at a file that isn't there.
 */
export async function createComment(
  viewer: Viewer,
  postId: string,
  content: string,
  parentId?: string | null,
  imageFiles: File[] = [],
): Promise<CommentItem> {
  const files = imageFiles.filter((f) => f.size > 0);
  if (!content.trim() && files.length === 0) {
    fail(400, "Comment cannot be empty");
  }
  if (files.length > MAX_COMMENT_IMAGES) {
    fail(400, `A comment can hold at most ${MAX_COMMENT_IMAGES} images`);
  }
  if (files.some((f) => !f.type.startsWith("image/"))) {
    fail(400, "Only images can be attached to a comment");
  }

  const [post] = await db
    .select({ authorId: posts.userId })
    .from(posts)
    .where(eq(posts.id, postId));
  if (!post) fail(404, "Post not found");

  // `parentId` names the comment actually replied to, which may itself be a
  // reply. Threads are one level deep, so the new comment hangs off the
  // thread's top-level comment, but the reply notification goes to the author
  // of the comment that was replied to.
  let repliedTo: { id: string; userId: string } | null = null;
  let resolvedParentId: string | null = null;
  if (parentId) {
    const [parent] = await db
      .select({
        id: comments.id,
        postId: comments.postId,
        userId: comments.userId,
        parentId: comments.parentId,
      })
      .from(comments)
      .where(eq(comments.id, parentId));
    if (!parent) fail(404, "Comment not found");
    if (parent.postId !== postId) {
      fail(400, "That comment belongs to a different post");
    }
    repliedTo = { id: parent.id, userId: parent.userId };
    resolvedParentId = parent.parentId ?? parent.id;
  }

  const id = newId();
  const imageUrls: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const url = await uploadPublicFile(
      `comments/${postId}/${id}_${i}.${extensionOf(file)}`,
      file,
    );
    if (!url) {
      // Don't post a comment missing some of what was attached.
      await removeStoredFiles(imageUrls).catch(() => {});
      fail(502, "Couldn't upload the images. Try again.");
    }
    imageUrls.push(url);
  }

  await db.insert(comments).values({
    id,
    postId,
    userId: viewer.id,
    content: content.trim(),
    images: imageUrls.length > 0 ? JSON.stringify(imageUrls) : null,
    parentId: resolvedParentId,
    createdAt: new Date(),
  });

  const [inserted] = await db
    .select(commentColumns)
    .from(comments)
    .leftJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.id, id));

  // The comment itself is already durable. Notification bookkeeping is
  // secondary, so a failure here must not turn a posted comment into an error.
  try {
    if (repliedTo) {
      await recordCommentReplyNotification({
        commentId: repliedTo.id,
        actorId: viewer.id,
        recipientId: repliedTo.userId,
      });
    }
    // A reply to the post author's own comment already told them, more
    // specifically, through the reply notification.
    if (repliedTo?.userId !== post.authorId) {
      await recordPostCommentNotification({
        postId,
        actorId: viewer.id,
        recipientId: post.authorId,
      });
    }
  } catch (error) {
    console.error("failed to record comment notification", error);
  }

  return toCommentItem(inserted, { likeCount: 0, hasLiked: false, replyCount: 0 });
}

/** Loads a comment the viewer is about to change, refusing anyone but its author. */
async function findOwnComment(viewer: Viewer, commentId: string) {
  const [comment] = await db
    .select({
      id: comments.id,
      postId: comments.postId,
      userId: comments.userId,
      parentId: comments.parentId,
      images: comments.images,
    })
    .from(comments)
    .where(eq(comments.id, commentId));

  if (!comment) fail(404, "Comment not found");
  if (comment.userId !== viewer.id) {
    fail(403, "You can only change your own comments");
  }
  return comment;
}

export async function updateComment(
  viewer: Viewer,
  commentId: string,
  content: string,
): Promise<EditCommentResult> {
  const text = content.trim();
  const comment = await findOwnComment(viewer, commentId);
  // Editing changes only the text, so a comment with images may drop it.
  if (!text && parseImages(comment.images).length === 0) {
    fail(400, "Comment cannot be empty");
  }

  await db
    .update(comments)
    .set({ content: text })
    .where(and(eq(comments.id, commentId), eq(comments.userId, viewer.id)));

  return { content: text };
}

/**
 * Deletes the viewer's comment together with its replies. Threads are one level
 * deep (createComment re-parents a reply-to-a-reply onto the top-level
 * comment), and `parent_id` has no foreign key, so the replies go explicitly
 * here. Likes on all of them cascade.
 */
export async function deleteComment(
  viewer: Viewer,
  commentId: string,
): Promise<void> {
  const comment = await findOwnComment(viewer, commentId);

  const removed = await db
    .delete(comments)
    .where(or(eq(comments.id, commentId), eq(comments.parentId, commentId)))
    .returning({
      id: comments.id,
      userId: comments.userId,
      images: comments.images,
    });

  // The comments are already gone; their files and the notification
  // bookkeeping are secondary, so a failure in either must not report the
  // delete as failed.
  try {
    await removeStoredFiles(removed.flatMap((r) => parseImages(r.images)));
  } catch (error) {
    console.error("failed to remove comment images", error);
  }
  try {
    await settleCommentNotifications(
      comment.postId,
      removed.map((r) => r.userId),
    );
    await settleReplyNotifications(
      comment,
      removed.map((r) => r.id),
    );
  } catch (error) {
    console.error("failed to update comment notification", error);
  }
}

/**
 * After comments leave a thread. Reply notifications about the deleted
 * comments go entirely, since there is nothing left to point at. When the
 * deleted comment was a reply, its thread stands, and its author drops out of
 * the thread's open reply notifications once they have no reply left in it.
 * Which comment in the thread a reply answered isn't stored, so "no reply left
 * in the thread" is the closest test.
 */
async function settleReplyNotifications(
  deleted: { userId: string; parentId: string | null },
  removedIds: string[],
): Promise<void> {
  await deleteCommentReplyNotifications(removedIds);

  const threadId = deleted.parentId;
  if (!threadId) return;

  const thread = await db
    .select({
      id: comments.id,
      userId: comments.userId,
      parentId: comments.parentId,
    })
    .from(comments)
    .where(or(eq(comments.id, threadId), eq(comments.parentId, threadId)));

  const stillReplying = thread.some(
    (c) => c.parentId === threadId && c.userId === deleted.userId,
  );
  if (stillReplying) return;

  await removeCommentReplyNotifications(
    thread.map((c) => c.id),
    deleted.userId,
  );
}

/**
 * After comments leave a post: anyone in `authorIds` with no comment left on it
 * drops out of the post author's open comment notification. The author is told
 * to re-read either way, since the notification may have been pointing at a
 * comment that no longer exists.
 */
async function settleCommentNotifications(
  postId: string,
  authorIds: string[],
): Promise<void> {
  const [post] = await db
    .select({ authorId: posts.userId })
    .from(posts)
    .where(eq(posts.id, postId));
  if (!post) return;

  const actorIds = [...new Set(authorIds)].filter((id) => id !== post.authorId);
  if (actorIds.length > 0) {
    const stillCommenting = await db
      .selectDistinct({ userId: comments.userId })
      .from(comments)
      .where(
        and(eq(comments.postId, postId), inArray(comments.userId, actorIds)),
      );
    const remaining = new Set(stillCommenting.map((r) => r.userId));

    for (const actorId of actorIds) {
      if (remaining.has(actorId)) continue;
      await removePostCommentNotification({
        postId,
        actorId,
        recipientId: post.authorId,
      });
    }
  }

  publish(userTopic(post.authorId), { kind: "notifications-changed" });
}

export async function toggleLikeComment(
  viewer: Viewer,
  commentId: string,
): Promise<LikeResult> {
  const userId = viewer.id;

  // Atomic toggle — no read-then-write window. The DELETE either claims the
  // existing row or reports none (Postgres serializes concurrent deletes on the
  // row lock), and the INSERT cannot duplicate thanks to the unique index on
  // (comment_id, user_id).
  const deleted = await db
    .delete(commentLikes)
    .where(
      and(
        eq(commentLikes.commentId, commentId),
        eq(commentLikes.userId, userId),
      ),
    )
    .returning({ id: commentLikes.id });

  let liked: boolean;
  if (deleted.length > 0) {
    liked = false;
  } else {
    await db
      .insert(commentLikes)
      .values({
        id: newId(),
        commentId,
        userId,
        createdAt: new Date(),
      })
      .onConflictDoNothing({
        target: [commentLikes.commentId, commentLikes.userId],
      });
    // Either we inserted, or a concurrent request beat us to it. Either way a
    // like row now exists for this user.
    liked = true;
  }

  const [result] = await db
    .select({ count: count() })
    .from(commentLikes)
    .where(eq(commentLikes.commentId, commentId));

  return { liked, likeCount: Number(result?.count ?? 0) };
}
