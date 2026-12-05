import { and, desc, eq, lt } from "drizzle-orm";
import { posts, user } from "@groupss/db/schema";
import type {
  CreatedProfilePost,
  ProfilePostsPage,
} from "@groupss/shared/api-types";
import { newId } from "@groupss/shared/id";
import { parseLinkPreview } from "@groupss/shared/links";
import { profileFeedId } from "@groupss/shared/profile-feed";
import { db } from "../db";
import { fail, type Viewer } from "../http";
import { resolvePostLinkPreview } from "../lib/link-preview";
import { parseImages } from "../lib/posts";
import { extensionOf, uploadPublicFile } from "../lib/storage";

const MAX_IMAGES = 10;
const PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;

/**
 * Posts on someone's profile. Readable by anyone who can see the profile —
 * unlike group feeds there is no membership to check.
 */
export async function getProfilePosts(
  handle: string,
  cursor?: string,
  limit = PAGE_SIZE,
): Promise<ProfilePostsPage> {
  const pageSize = Math.min(Math.max(1, Math.floor(limit) || PAGE_SIZE), MAX_PAGE_SIZE);

  const [owner] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.handle, handle.toLowerCase()));

  if (!owner) return { posts: [], nextCursor: null };

  const conditions = [
    eq(posts.groupId, profileFeedId(owner.id)),
    eq(posts.status, "approved"),
  ];
  if (cursor) {
    const cursorDate = new Date(cursor);
    if (Number.isNaN(cursorDate.getTime())) fail(400, "Invalid cursor");
    conditions.push(lt(posts.createdAt, cursorDate));
  }

  const rows = await db
    .select({
      id: posts.id,
      userId: posts.userId,
      userName: user.name,
      userHandle: user.handle,
      userImage: user.image,
      content: posts.content,
      images: posts.images,
      linkPreview: posts.linkPreview,
      createdAt: posts.createdAt,
    })
    .from(posts)
    .leftJoin(user, eq(posts.userId, user.id))
    .where(and(...conditions))
    .orderBy(desc(posts.createdAt))
    .limit(pageSize + 1);

  const hasMore = rows.length > pageSize;
  const items = hasMore ? rows.slice(0, pageSize) : rows;

  return {
    posts: items.map((p) => ({
      ...p,
      images: parseImages(p.images),
      linkPreview: parseLinkPreview(p.linkPreview),
    })),
    nextCursor: hasMore
      ? items[items.length - 1].createdAt.toISOString()
      : null,
  };
}

/**
 * Writes a post to the caller's own profile feed. The target is taken from the
 * session rather than the request, so there is no way to post onto someone
 * else's profile through this endpoint.
 */
export async function createProfilePost(
  viewer: Viewer,
  formData: FormData,
): Promise<CreatedProfilePost> {
  const rawContent = formData.get("content");
  const content = (typeof rawContent === "string" ? rawContent : "").trim();
  const imageFiles = formData
    .getAll("images")
    .filter((f): f is File => f instanceof File && f.size > 0);

  if (!content && imageFiles.length === 0) {
    fail(400, "Post content or an image is required");
  }
  if (imageFiles.length > MAX_IMAGES) {
    fail(400, `A post can hold at most ${MAX_IMAGES} images`);
  }

  const userId = viewer.id;
  const postId = newId();
  const imageUrls: string[] = [];

  for (let i = 0; i < imageFiles.length; i++) {
    const file = imageFiles[i];
    const url = await uploadPublicFile(
      `profiles/${userId}/posts/${postId}_${i}.${extensionOf(file)}`,
      file,
    );
    if (url) imageUrls.push(url);
  }

  const createdAt = new Date();

  // Fetched from the post's own text rather than taken from the client, so a
  // card can only ever describe a link the post actually contains.
  const previewUrl = formData.get("previewUrl");
  const linkPreview = await resolvePostLinkPreview(
    content,
    typeof previewUrl === "string" ? previewUrl : null,
  );

  await db.insert(posts).values({
    id: postId,
    groupId: profileFeedId(userId),
    userId,
    content,
    images: imageUrls.length > 0 ? JSON.stringify(imageUrls) : null,
    linkPreview,
    // Your own profile has no moderator, so the post is live on arrival.
    status: "approved",
    createdAt,
    approvedAt: createdAt,
  });

  return {
    id: postId,
    images: imageUrls,
    linkPreview: parseLinkPreview(linkPreview),
    createdAt,
  };
}
