import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { commentLikes, comments, likes, posts, user } from "@groupss/db/schema";
import type {
  CommentItem,
  LikeResult,
  PostPageData,
} from "@groupss/shared/api-types";
import { newId } from "@groupss/shared/id";
import { parseLinkPreview } from "@groupss/shared/links";
import { parseVideos } from "@groupss/shared/media";
import { db } from "../db";
import { fail, type Viewer } from "../http";
import { loadPollResults } from "../lib/polls";
import { parseImages } from "../lib/posts";
import { getLikeCount } from "./groups";

const commentColumns = {
  id: comments.id,
  postId: comments.postId,
  userId: comments.userId,
  userName: user.name,
  userHandle: user.handle,
  userImage: user.image,
  content: comments.content,
  parentId: comments.parentId,
  createdAt: comments.createdAt,
};

/**
 * Everything the post page renders in one round trip: the post with its like
 * state and the post it shares (if any), the top-level comments, and the
 * viewer's own profile for the composer.
 */
export async function getPostPage(
  viewer: Viewer,
  postId: string,
): Promise<PostPageData | null> {
  const [post] = await db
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
    })
    .from(posts)
    .leftJoin(user, eq(posts.userId, user.id))
    .where(eq(posts.id, postId));

  if (!post) return null;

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
      origContent: origPost?.content ?? null,
      origImages: origPost?.images ?? null,
      origVideos: origPost?.videos ?? null,
      origUserName: origPost?.userName ?? null,
      origUserImage: origPost?.userImage ?? null,
      origCreatedAt: origPost?.createdAt ?? null,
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
    .orderBy(desc(comments.createdAt));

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

  return topLevel.map((c) => ({
    ...c,
    likeCount: likeCountMap.get(c.id) ?? 0,
    hasLiked: userLikeSet.has(c.id),
    replyCount: replyCountMap.get(c.id) ?? 0,
  }));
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

  return replies.map((r) => ({
    ...r,
    likeCount: likeCountMap.get(r.id) ?? 0,
    hasLiked: userLikeSet.has(r.id),
    replyCount: 0,
  }));
}

export async function createComment(
  viewer: Viewer,
  postId: string,
  content: string,
  parentId?: string | null,
): Promise<CommentItem> {
  if (!content.trim()) fail(400, "Comment cannot be empty");

  let resolvedParentId = parentId || null;
  if (resolvedParentId) {
    const [parent] = await db
      .select({ id: comments.id, parentId: comments.parentId })
      .from(comments)
      .where(eq(comments.id, resolvedParentId));
    if (parent?.parentId) {
      resolvedParentId = parent.parentId;
    }
  }

  const id = newId();
  await db.insert(comments).values({
    id,
    postId,
    userId: viewer.id,
    content: content.trim(),
    parentId: resolvedParentId,
    createdAt: new Date(),
  });

  const [inserted] = await db
    .select(commentColumns)
    .from(comments)
    .leftJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.id, id));

  return { ...inserted, likeCount: 0, hasLiked: false, replyCount: 0 };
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
