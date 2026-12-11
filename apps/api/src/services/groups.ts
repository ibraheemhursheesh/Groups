import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  type SQL,
} from "drizzle-orm";
import {
  comments,
  joinRequests,
  likes,
  member as memberTable,
  organization,
  pollVotes,
  posts,
  user,
} from "@groupss/db/schema";
import type {
  CreateGroupResult,
  CreatePostResult,
  EditPostResult,
  FeedPage,
  FeedPost,
  GroupPageData,
  HomeGroup,
  HomeGroups,
  LikeResult,
  MemberSearchResult,
  MyPendingPost,
  PendingJoinRequest,
  PendingPost,
  PollVoteResult,
  PreviewPost,
  SharePostResult,
  VideoUploadTarget,
} from "@groupss/shared/api-types";
import { newId } from "@groupss/shared/id";
import { parseLinkPreview } from "@groupss/shared/links";
import { parseVideos, type PostVideo } from "@groupss/shared/media";
import {
  buildPoll,
  buildPollResults,
  parsePoll,
  unvotedPollResults,
} from "@groupss/shared/poll";
import { groupTopic } from "@groupss/shared/realtime";
import {
  containsPattern,
  MAX_SEARCH_QUERY_LENGTH,
  SEARCH_PAGE_SIZE,
  searchTerms,
} from "@groupss/shared/search";
import {
  canChangeRole,
  canKick,
  canTransferOwnership,
  isModerator,
  type AssignableRole,
} from "@groupss/shared/roles";
import { auth } from "../auth";
import { db } from "../db";
import { fail, type Viewer } from "../http";
import { resolvePostLinkPreview } from "../lib/link-preview";
import {
  recordPostLikeNotification,
  removePostLikeNotification,
} from "../lib/notifications";
import { loadPollCounts, loadPollResults } from "../lib/polls";
import { parseImages } from "../lib/posts";
import {
  extensionOf,
  publicUrl,
  removeStoredFiles,
  storageBucket,
  uploadGroupCover,
  uploadPublicFile,
} from "../lib/storage";
import { env } from "../env";
import { announceMembership, publish } from "../realtime/bus";

const MAX_FEED_PAGE = 50;

/** The most posts an admin may pick for the group's preview. */
const MAX_PREVIEW_POSTS = 10;

const slugFor = (name: string) =>
  name.trim().toLowerCase().replace(/\s+/g, "-") + "-" + newId().slice(0, 8);

const parseMetadata = (metadata: unknown): Record<string, unknown> | null => {
  if (!metadata) return null;
  if (typeof metadata === "object") return metadata as Record<string, unknown>;
  try {
    return JSON.parse(metadata as string);
  } catch {
    return null;
  }
};

/**
 * Validate the client-supplied `videos` payload for createPost. Each entry's
 * `src` must live under this group's own video folder in Storage, so a caller
 * can't attach a URL it was never granted an upload token for.
 */
const parsePostVideos = (raw: unknown, groupId: string): PostVideo[] => {
  if (typeof raw !== "string" || !raw) return [];
  const base = publicUrl(`${groupId}/posts/videos/`);
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (v): v is PostVideo =>
          v && typeof v.src === "string" && v.src.startsWith(base),
      )
      .map((v) => ({
        id: typeof v.id === "string" ? v.id : newId(),
        status: v.status === "ready" ? "ready" : "processing",
        src: v.src,
        type: typeof v.type === "string" ? v.type : "video/mp4",
        ...(typeof v.poster === "string" ? { poster: v.poster } : {}),
        ...(typeof v.hls === "string" ? { hls: v.hls } : {}),
      }));
  } catch {
    return [];
  }
};

/** The caller's membership in a group, or undefined if they aren't in it. */
async function findMembership(headers: Headers, groupId: string, userId: string) {
  let memberResult = null;
  try {
    memberResult = await auth.api.getFullOrganization({
      headers,
      query: { organizationId: groupId },
    });
  } catch {
    // Not a member — the lookup itself is refused.
  }
  return memberResult?.members.find((m) => m.userId === userId);
}

/** The role `userId` holds in `groupId`, or null when they aren't in it. */
async function roleIn(groupId: string, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ role: memberTable.role })
    .from(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, groupId),
        eq(memberTable.userId, userId),
      ),
    );
  return row?.role ?? null;
}

/** Stops the request unless `userId` is an admin or subadmin of `groupId`. */
async function requireModerator(
  groupId: string,
  userId: string,
  message: string,
): Promise<void> {
  if (!isModerator(await roleIn(groupId, userId))) {
    fail(403, message);
  }
}

/** A member row of `groupId` by its id, or a 404. */
async function findGroupMember(groupId: string, memberId: string) {
  const [row] = await db
    .select({ userId: memberTable.userId, role: memberTable.role })
    .from(memberTable)
    .where(
      and(eq(memberTable.id, memberId), eq(memberTable.organizationId, groupId)),
    );
  if (!row) {
    fail(404, "Member not found");
  }
  return row;
}

/**
 * The images on every comment under `postIds`, to remove from Storage when
 * those posts go: the comments themselves leave with their post by cascade.
 */
async function commentImageUrlsForPosts(postIds: string[]): Promise<string[]> {
  if (postIds.length === 0) return [];
  const rows = await db
    .select({ images: comments.images })
    .from(comments)
    .where(inArray(comments.postId, postIds));
  return rows.flatMap((r) => parseImages(r.images));
}

async function uploadPostImages(
  files: File[],
  pathFor: (file: File, index: number) => string,
): Promise<string[]> {
  const urls: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file && file.size > 0) {
      const url = await uploadPublicFile(pathFor(file, i), file);
      if (url) urls.push(url);
    }
  }
  return urls;
}

const formFiles = (formData: FormData, key: string) =>
  formData.getAll(key).filter((f): f is File => f instanceof File);

const formString = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : null;
};

// ---- Groups ----------------------------------------------------------------

export async function createGroup(
  viewer: Viewer,
  formData: FormData,
): Promise<CreateGroupResult> {
  const name = formString(formData, "name");
  const description = formString(formData, "description");
  const coverFile = formFiles(formData, "cover")[0] ?? null;

  if (!name || name.trim().length === 0) {
    fail(400, "Group name is required");
  }

  const groupId = newId();
  let logo: string | undefined;
  if (coverFile && coverFile.size > 0) {
    logo = (await uploadGroupCover(coverFile, groupId)) ?? undefined;
  }

  const result = await auth.api.createOrganization({
    body: {
      name: name.trim(),
      slug: slugFor(name),
      logo,
      metadata: { description: description?.trim() || "" },
      userId: viewer.id,
    },
  });

  if (!result) {
    fail(500, "Failed to create group");
  }

  announceMembership(viewer.id, { groupId: result.id, joined: true });

  return { id: result.id };
}

/**
 * Splits every group into the two home-page tabs: the ones the user is already
 * in, and the ones they could join. "Discover" deliberately includes private
 * groups too — a private group can be joined by request, so hiding it from here
 * left no way to ever find it.
 */
export async function listHomeGroups(viewer: Viewer): Promise<HomeGroups> {
  const allOrgs = await db
    .select({
      id: organization.id,
      name: organization.name,
      logo: organization.logo,
      metadata: organization.metadata,
    })
    .from(organization)
    .orderBy(desc(organization.createdAt));

  const memberships = await db
    .select({ organizationId: memberTable.organizationId })
    .from(memberTable)
    .where(eq(memberTable.userId, viewer.id));

  const memberOrgIds = new Set(memberships.map((m) => m.organizationId));

  const previewCounts = await db
    .select({ groupId: posts.groupId, count: count() })
    .from(posts)
    .where(and(isNotNull(posts.previewPickedAt), eq(posts.status, "approved")))
    .groupBy(posts.groupId);
  const previewCountMap = new Map(
    previewCounts.map((c) => [c.groupId, Number(c.count)]),
  );

  const joined: HomeGroup[] = [];
  const discover: HomeGroup[] = [];
  for (const { metadata, ...org } of allOrgs) {
    const description = parseMetadata(metadata)?.description;
    (memberOrgIds.has(org.id) ? joined : discover).push({
      ...org,
      description: typeof description === "string" ? description : "",
      previewPostCount: Math.min(
        previewCountMap.get(org.id) ?? 0,
        MAX_PREVIEW_POSTS,
      ),
    });
  }

  return { joined, discover };
}

export async function getApprovedPosts(
  viewer: Viewer,
  groupId: string,
  cursor?: string,
  limit = 10,
): Promise<FeedPage> {
  return loadFeedPage(
    viewer,
    [eq(posts.groupId, groupId), eq(posts.status, "approved")],
    cursor,
    limit,
  );
}

/**
 * The group's approved posts whose text contains every word of `query`,
 * ignoring case, newest first and paged like the feed. A share matches on
 * what the sharer wrote, not on the post it quotes, so a match isn't listed
 * again for every share of it.
 *
 * Open to whoever may read the feed: members, and anyone for a public group.
 */
export async function searchGroupPosts(
  viewer: Viewer,
  groupId: string,
  query: string,
  cursor?: string,
  limit = SEARCH_PAGE_SIZE,
): Promise<FeedPage> {
  if (query.length > MAX_SEARCH_QUERY_LENGTH) {
    fail(400, `Search is limited to ${MAX_SEARCH_QUERY_LENGTH} characters`);
  }
  const terms = searchTerms(query);
  if (terms.length === 0) fail(400, "Nothing to search for");

  const [org] = await db
    .select({ metadata: organization.metadata })
    .from(organization)
    .where(eq(organization.id, groupId));
  if (!org) fail(404, "Group not found");
  if (
    parseMetadata(org.metadata)?.isPrivate &&
    (await roleIn(groupId, viewer.id)) === null
  ) {
    fail(403, "Not a member of this group");
  }

  return loadFeedPage(
    viewer,
    [
      eq(posts.groupId, groupId),
      eq(posts.status, "approved"),
      ...terms.map((term) => ilike(posts.content, containsPattern(term))),
    ],
    cursor,
    limit,
  );
}

/**
 * One page of approved posts matching `filters`, newest approval first, with
 * everything the feed draws for each: likes, comments, poll, the post a share
 * quotes. `cursor` is the previous page's `nextCursor`.
 */
async function loadFeedPage(
  viewer: Viewer,
  filters: SQL[],
  cursor: string | undefined,
  limit: number,
): Promise<FeedPage> {
  const pageSize = Math.min(Math.max(1, Math.floor(limit) || 10), MAX_FEED_PAGE);

  const conditions = [...filters];
  if (cursor) {
    const cursorDate = new Date(cursor);
    if (Number.isNaN(cursorDate.getTime())) fail(400, "Invalid cursor");
    conditions.push(lt(posts.approvedAt, cursorDate));
  }

  const result = await db
    .select({
      id: posts.id,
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
    .where(and(...conditions))
    .leftJoin(user, eq(posts.userId, user.id))
    .orderBy(desc(posts.approvedAt))
    .limit(pageSize + 1);

  const hasMore = result.length > pageSize;
  const items = hasMore ? result.slice(0, pageSize) : result;

  const sharedPostIds = items
    .map((p) => p.originalPostId)
    .filter((id): id is string => id !== null);

  const origPosts =
    sharedPostIds.length > 0
      ? await db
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
          .where(inArray(posts.id, sharedPostIds))
      : [];

  const origPostMap = new Map(origPosts.map((p) => [p.id, p]));

  const postIds = items.map((p) => p.id);

  const likeCounts =
    postIds.length > 0
      ? await db
          .select({ postId: likes.postId, count: count() })
          .from(likes)
          .where(inArray(likes.postId, postIds))
          .groupBy(likes.postId)
      : [];

  const userLikes =
    postIds.length > 0
      ? await db
          .select({ postId: likes.postId })
          .from(likes)
          .where(
            and(eq(likes.userId, viewer.id), inArray(likes.postId, postIds)),
          )
      : [];

  // Top-level comments only, the way the post page counts them, so the two
  // pages agree.
  const commentCounts =
    postIds.length > 0
      ? await db
          .select({ postId: comments.postId, count: count() })
          .from(comments)
          .where(and(inArray(comments.postId, postIds), isNull(comments.parentId)))
          .groupBy(comments.postId)
      : [];

  const likeCountMap = new Map(
    likeCounts.map((l) => [l.postId, Number(l.count)]),
  );
  const userLikeSet = new Set(userLikes.map((l) => l.postId));
  const commentCountMap = new Map(
    commentCounts.map((c) => [c.postId, Number(c.count)]),
  );

  const pollResults = await loadPollResults(items, viewer.id);

  const feed: FeedPost[] = items.map(({ previewPickedAt, ...p }) => {
    const orig = p.originalPostId ? origPostMap.get(p.originalPostId) : null;
    return {
      ...p,
      pickedForPreview: previewPickedAt !== null,
      images: parseImages(p.images),
      videos: parseVideos(p.videos),
      linkPreview: parseLinkPreview(p.linkPreview),
      // Already counted, already percentaged — the feed renders a poll without
      // knowing anything about how votes are stored.
      poll: pollResults.get(p.id) ?? null,
      likeCount: likeCountMap.get(p.id) ?? 0,
      hasLiked: userLikeSet.has(p.id),
      commentCount: commentCountMap.get(p.id) ?? 0,
      origContent: orig?.content ?? null,
      origImages: orig ? parseImages(orig.images) : null,
      origVideos: orig ? parseVideos(orig.videos) : null,
      origUserName: orig?.userName ?? null,
      origUserImage: orig?.userImage ?? null,
      origCreatedAt: orig?.createdAt ?? null,
    };
  });
  const nextCursor = hasMore
    ? (items[items.length - 1].approvedAt?.toISOString() ?? null)
    : null;

  return { posts: feed, nextCursor };
}

// ---- Group preview ----------------------------------------------------------
// Posts the admin picks from the feed to show people previewing the group
// (the drawer on the home page's Discover tab) before they join.

/**
 * The posts picked for `groupId`'s preview, in the order they were picked.
 * Open to anyone signed in, members or not, private group or not: showing
 * them to people outside the group is what the admin picked them for.
 */
export async function listPreviewPosts(groupId: string): Promise<PreviewPost[]> {
  const rows = await db
    .select({
      id: posts.id,
      userName: user.name,
      userImage: user.image,
      content: posts.content,
      images: posts.images,
      videos: posts.videos,
      linkPreview: posts.linkPreview,
      originalPostId: posts.originalPostId,
      createdAt: posts.createdAt,
    })
    .from(posts)
    .leftJoin(user, eq(posts.userId, user.id))
    .where(
      and(
        eq(posts.groupId, groupId),
        eq(posts.status, "approved"),
        isNotNull(posts.previewPickedAt),
      ),
    )
    .orderBy(asc(posts.previewPickedAt))
    .limit(MAX_PREVIEW_POSTS);

  // A share's card falls back on the post it quotes.
  const sharedIds = rows
    .map((p) => p.originalPostId)
    .filter((id): id is string => id !== null);
  const originals =
    sharedIds.length > 0
      ? await db
          .select({
            id: posts.id,
            content: posts.content,
            images: posts.images,
            videos: posts.videos,
            linkPreview: posts.linkPreview,
          })
          .from(posts)
          .where(inArray(posts.id, sharedIds))
      : [];
  const originalMap = new Map(originals.map((o) => [o.id, o]));

  const mediaOf = (p: {
    images: string | null;
    videos: string | null;
    linkPreview: string | null;
  }) => {
    const videos = parseVideos(p.videos);
    if (videos.length > 0) {
      return { thumbnail: videos[0].poster ?? null, isVideo: true };
    }
    const image =
      parseImages(p.images)[0] ?? parseLinkPreview(p.linkPreview)?.image ?? null;
    return image ? { thumbnail: image, isVideo: false } : null;
  };

  return rows.map((p) => {
    const orig = p.originalPostId ? originalMap.get(p.originalPostId) : undefined;
    const media = mediaOf(p) ??
      (orig && mediaOf(orig)) ?? { thumbnail: null, isVideo: false };
    return {
      id: p.id,
      userName: p.userName,
      userImage: p.userImage,
      content: p.content || orig?.content || "",
      ...media,
      createdAt: p.createdAt,
    };
  });
}

/**
 * Adds a post to `groupId`'s preview, or takes it out. The admin's alone, like
 * the group's other settings. Adding one already there, or removing one that
 * isn't, changes nothing.
 */
export async function setPostInPreview(
  viewer: Viewer,
  groupId: string,
  postId: string,
  picked: boolean,
): Promise<void> {
  if ((await roleIn(groupId, viewer.id)) !== "admin") {
    fail(403, "Only the group admin can choose the preview's posts");
  }

  const [post] = await db
    .select({ status: posts.status, previewPickedAt: posts.previewPickedAt })
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.groupId, groupId)));
  if (!post) {
    fail(404, "Post not found");
  }

  if (!picked) {
    if (post.previewPickedAt) {
      await db
        .update(posts)
        .set({ previewPickedAt: null })
        .where(eq(posts.id, postId));
    }
    return;
  }

  if (post.previewPickedAt) return;
  if (post.status !== "approved") {
    fail(400, "Only published posts can go in the preview");
  }

  const [{ picks }] = await db
    .select({ picks: count() })
    .from(posts)
    .where(and(eq(posts.groupId, groupId), isNotNull(posts.previewPickedAt)));
  if (Number(picks) >= MAX_PREVIEW_POSTS) {
    fail(
      409,
      `The preview already has ${MAX_PREVIEW_POSTS} posts. Remove one in the group's settings first.`,
    );
  }

  await db
    .update(posts)
    .set({ previewPickedAt: new Date() })
    .where(eq(posts.id, postId));
}

// ---- Moderation queues ------------------------------------------------------
// Read by the group page on load and, on their own, by the group menu, which
// fetches a queue when it is opened.

/** People waiting to be let into `groupId`, oldest first. */
async function queryJoinRequests(groupId: string): Promise<PendingJoinRequest[]> {
  return db
    .select({
      id: joinRequests.id,
      userId: joinRequests.userId,
      userName: user.name,
      userImage: user.image,
      createdAt: joinRequests.createdAt,
    })
    .from(joinRequests)
    .where(eq(joinRequests.groupId, groupId))
    .leftJoin(user, eq(joinRequests.userId, user.id))
    .orderBy(asc(joinRequests.createdAt));
}

/** Every post in `groupId` awaiting approval, oldest first. */
async function queryPendingPosts(groupId: string): Promise<PendingPost[]> {
  const rows = await db
    .select({
      id: posts.id,
      userId: posts.userId,
      userName: user.name,
      userImage: user.image,
      content: posts.content,
      images: posts.images,
      videos: posts.videos,
      linkPreview: posts.linkPreview,
      poll: posts.poll,
      createdAt: posts.createdAt,
    })
    .from(posts)
    .where(and(eq(posts.groupId, groupId), eq(posts.status, "pending")))
    .leftJoin(user, eq(posts.userId, user.id))
    .orderBy(asc(posts.createdAt));

  // A pending poll has no votes yet, so its choices are shown as written —
  // moderation is about the question, not the tally.
  return rows.map((p) => ({
    ...p,
    images: parseImages(p.images),
    videos: parseVideos(p.videos),
    linkPreview: parseLinkPreview(p.linkPreview),
    poll: unvotedPollResults(p.poll),
  }));
}

/** `userId`'s own posts in `groupId` awaiting approval, newest first. */
async function queryMyPendingPosts(
  groupId: string,
  userId: string,
): Promise<MyPendingPost[]> {
  const rows = await db
    .select({
      id: posts.id,
      content: posts.content,
      images: posts.images,
      videos: posts.videos,
      poll: posts.poll,
      createdAt: posts.createdAt,
    })
    .from(posts)
    .where(
      and(
        eq(posts.groupId, groupId),
        eq(posts.userId, userId),
        eq(posts.status, "pending"),
      ),
    )
    .orderBy(desc(posts.createdAt));

  return rows.map((p) => ({
    ...p,
    images: parseImages(p.images),
    videos: parseVideos(p.videos),
    poll: unvotedPollResults(p.poll),
  }));
}

/** The join-request queue. Admins and subadmins only. */
export async function listJoinRequests(
  viewer: Viewer,
  groupId: string,
): Promise<PendingJoinRequest[]> {
  await requireModerator(
    groupId,
    viewer.id,
    "Only the admin and subadmins can see join requests",
  );
  return queryJoinRequests(groupId);
}

/** The pending-post queue. Admins and subadmins only. */
export async function listPendingPosts(
  viewer: Viewer,
  groupId: string,
): Promise<PendingPost[]> {
  await requireModerator(
    groupId,
    viewer.id,
    "Only the admin and subadmins can see pending posts",
  );
  return queryPendingPosts(groupId);
}

/** The viewer's own posts still waiting for approval. Any member. */
export async function listMyPendingPosts(
  viewer: Viewer,
  groupId: string,
): Promise<MyPendingPost[]> {
  if ((await roleIn(groupId, viewer.id)) === null) {
    fail(403, "Not a member of this group");
  }
  return queryMyPendingPosts(groupId, viewer.id);
}

export async function getGroupPageData(
  viewer: Viewer,
  headers: Headers,
  groupId: string,
): Promise<GroupPageData | null> {
  const [org] = await db
    .select()
    .from(organization)
    .where(eq(organization.id, groupId));

  if (!org) {
    return null;
  }

  const meta = parseMetadata(org.metadata);

  let orgResult = null;
  try {
    orgResult = await auth.api.getFullOrganization({
      headers,
      query: { organizationId: groupId },
    });
  } catch {
    // User is not a member — orgResult stays null
  }

  const currentMember = orgResult?.members.find(
    (m) => m.userId === viewer.id,
  );

  const isPublicGroup = !meta?.isPrivate;

  // Admins and subadmins both work the join-request and pending-post queues.
  const canModerate = isModerator(currentMember?.role);

  // Fetch the current user's full profile (including Google photo URL)
  const [currentUserProfile] = await db
    .select({ image: user.image, handle: user.handle })
    .from(user)
    .where(eq(user.id, viewer.id));
  const currentUserImage = currentUserProfile?.image ?? null;
  const currentUserHandle = currentUserProfile?.handle ?? null;

  const [joinRequest] = currentMember
    ? []
    : await db
        .select()
        .from(joinRequests)
        .where(
          and(
            eq(joinRequests.groupId, groupId),
            eq(joinRequests.userId, viewer.id),
          ),
        );

  const pendingRequests = canModerate ? await queryJoinRequests(groupId) : [];
  const pendingPosts = canModerate ? await queryPendingPosts(groupId) : [];

  // Use getApprovedPosts for the initial page to get cursor-based pagination
  const { posts: approvedPosts, nextCursor } =
    currentMember || isPublicGroup
      ? await getApprovedPosts(viewer, groupId, undefined, 10)
      : { posts: [], nextCursor: null };

  const myPendingPosts = currentMember
    ? await queryMyPendingPosts(groupId, viewer.id)
    : [];

  const members = (orgResult?.members ?? []).map((m) => ({
    id: m.id,
    userId: m.userId,
    userName: m.user?.name ?? null,
    userImage: m.user?.image ?? null,
    role: m.role as string,
  }));

  return {
    // Only what the page renders. The full Better Auth organization carries
    // every member's email, which has no business leaving the server.
    organization: {
      id: org.id,
      name: org.name,
      slug: org.slug,
      logo: org.logo,
      metadata: org.metadata,
      createdAt: org.createdAt,
    },
    currentMember: currentMember
      ? {
          id: currentMember.id,
          userId: currentMember.userId,
          role: currentMember.role as string,
          user: currentMember.user
            ? {
                name: currentMember.user.name ?? null,
                image: currentMember.user.image ?? null,
              }
            : null,
        }
      : null,
    currentUserImage,
    currentUserHandle,
    joinRequest: joinRequest
      ? {
          id: joinRequest.id,
          groupId: joinRequest.groupId,
          userId: joinRequest.userId,
          createdAt: joinRequest.createdAt,
        }
      : null,
    pendingRequests,
    pendingPosts,
    approvedPosts,
    approvedNextCursor: nextCursor,
    myPendingPosts,
    members,
  };
}

export async function requestToJoin(
  viewer: Viewer,
  groupId: string,
): Promise<void> {
  const [existing] = await db
    .select()
    .from(joinRequests)
    .where(
      and(eq(joinRequests.groupId, groupId), eq(joinRequests.userId, viewer.id)),
    );

  if (existing) {
    return;
  }

  const [org] = await db
    .select()
    .from(organization)
    .where(eq(organization.id, groupId));

  if (!org) {
    fail(404, "Group not found");
  }

  const meta = parseMetadata(org.metadata);
  const isPublic = !meta?.isPrivate;

  if (isPublic) {
    await auth.api.addMember({
      body: {
        organizationId: groupId,
        userId: viewer.id,
        role: "member",
      },
    });
    announceMembership(viewer.id, { groupId, joined: true });
  } else {
    await db.insert(joinRequests).values({
      id: newId(),
      groupId,
      userId: viewer.id,
      createdAt: new Date(),
    });
  }
}

export async function handleJoinRequest(
  viewer: Viewer,
  groupId: string,
  requestId: string,
  action: "approve" | "reject",
): Promise<void> {
  await requireModerator(
    groupId,
    viewer.id,
    "Only the admin and subadmins can handle join requests",
  );

  const [jr] = await db
    .select()
    .from(joinRequests)
    .where(eq(joinRequests.id, requestId));

  if (!jr || jr.groupId !== groupId) {
    fail(400, "Invalid request");
  }

  await db.delete(joinRequests).where(eq(joinRequests.id, requestId));

  if (action === "approve") {
    await auth.api.addMember({
      body: {
        organizationId: groupId,
        userId: jr.userId,
        role: "member",
      },
    });
    announceMembership(jr.userId, { groupId, joined: true });
  }
}

export async function leaveGroup(viewer: Viewer, groupId: string): Promise<void> {
  const [memberRecord] = await db
    .select()
    .from(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, groupId),
        eq(memberTable.userId, viewer.id),
      ),
    );

  if (!memberRecord) {
    fail(403, "Not a member of this group");
  }

  if (memberRecord.role === "admin") {
    fail(
      400,
      "Admins cannot leave. Transfer ownership or delete the group instead.",
    );
  }

  await db
    .delete(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, groupId),
        eq(memberTable.userId, viewer.id),
      ),
    );

  await db
    .delete(joinRequests)
    .where(
      and(eq(joinRequests.groupId, groupId), eq(joinRequests.userId, viewer.id)),
    );

  announceMembership(viewer.id, { groupId, joined: false });
}

export async function deleteGroup(
  viewer: Viewer,
  headers: Headers,
  groupId: string,
): Promise<void> {
  // Checked up front: Better Auth refuses a non-admin too, but only after the
  // posts below would already be gone.
  if ((await roleIn(groupId, viewer.id)) !== "admin") {
    fail(403, "Only the admin can delete the group");
  }

  const groupPosts = await db
    .select({ id: posts.id, images: posts.images })
    .from(posts)
    .where(eq(posts.groupId, groupId));

  const imageUrls = [
    ...groupPosts.flatMap((p) => parseImages(p.images)),
    ...(await commentImageUrlsForPosts(groupPosts.map((p) => p.id))),
  ];

  await db.delete(posts).where(eq(posts.groupId, groupId));
  await db.delete(joinRequests).where(eq(joinRequests.groupId, groupId));

  await removeStoredFiles(imageUrls);

  await auth.api.deleteOrganization({
    headers,
    body: {
      organizationId: groupId,
    },
  });
}

/**
 * Removes a member from the group. The admin can remove subadmins and members;
 * a subadmin, plain members only. Done here rather than through Better Auth's
 * removeMember, which grants by permission alone and can't express that.
 */
export async function kickMember(
  viewer: Viewer,
  groupId: string,
  memberId: string,
): Promise<void> {
  const target = await findGroupMember(groupId, memberId);
  const actorRole = await roleIn(groupId, viewer.id);

  if (!canKick(actorRole, target.role)) {
    if (!isModerator(actorRole)) {
      fail(403, "Only the admin and subadmins can remove members");
    }
    fail(
      403,
      target.role === "subadmin"
        ? "Only the admin can remove a subadmin"
        : "This member can't be removed",
    );
  }

  await db.delete(memberTable).where(eq(memberTable.id, memberId));

  announceMembership(target.userId, { groupId, joined: false });
}

/**
 * Makes a member a subadmin, or a subadmin a plain member again. Only the
 * admin may, and the admin's own role is never changed this way.
 */
export async function setMemberRole(
  viewer: Viewer,
  groupId: string,
  memberId: string,
  role: AssignableRole,
): Promise<void> {
  const target = await findGroupMember(groupId, memberId);

  if (!canChangeRole(await roleIn(groupId, viewer.id), target.role)) {
    fail(403, "Only the admin can change a member's role");
  }

  await db
    .update(memberTable)
    .set({ role })
    .where(eq(memberTable.id, memberId));
}

/**
 * Hands the group to another member, a subadmin or a plain one: they become
 * the admin, and the caller, admin until now, becomes a plain member.
 *
 * One transaction, and the caller is demoted only if they are still the admin
 * when it runs, so two transfers sent at once can't leave the group with two
 * admins: the second waits on the first's row lock, then finds no admin row
 * to demote and rolls back.
 */
export async function transferOwnership(
  viewer: Viewer,
  groupId: string,
  memberId: string,
): Promise<void> {
  const target = await findGroupMember(groupId, memberId);

  if (!canTransferOwnership(await roleIn(groupId, viewer.id), target.role)) {
    fail(403, "Only the admin can transfer ownership of the group");
  }

  await db.transaction(async (tx) => {
    const demoted = await tx
      .update(memberTable)
      .set({ role: "member" })
      .where(
        and(
          eq(memberTable.organizationId, groupId),
          eq(memberTable.userId, viewer.id),
          eq(memberTable.role, "admin"),
        ),
      )
      .returning({ id: memberTable.id });
    if (demoted.length === 0) {
      fail(409, "You are no longer this group's admin");
    }

    const promoted = await tx
      .update(memberTable)
      .set({ role: "admin" })
      .where(
        and(eq(memberTable.id, memberId), eq(memberTable.organizationId, groupId)),
      )
      .returning({ id: memberTable.id });
    if (promoted.length === 0) {
      fail(409, "That member is no longer in the group");
    }
  });
}

export async function updateGroupSettings(
  viewer: Viewer,
  groupId: string,
  formData: FormData,
): Promise<void> {
  const name = formString(formData, "name");
  const description = formString(formData, "description");
  const isPrivate = formData.get("isPrivate") === "true";
  const autoApprovePosts = formData.get("autoApprovePosts") === "true";
  const coverFile = formFiles(formData, "cover")[0] ?? null;

  const [org] = await db
    .select()
    .from(organization)
    .where(eq(organization.id, groupId));

  if (!org) {
    fail(404, "Group not found");
  }

  const [adminMember] = await db
    .select()
    .from(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, groupId),
        eq(memberTable.userId, viewer.id),
        eq(memberTable.role, "admin"),
      ),
    );

  if (!adminMember) {
    fail(403, "Only the admin can change settings");
  }

  const updates: Partial<typeof organization.$inferInsert> = {};

  if (name && name.trim().length > 0 && name.trim() !== org.name) {
    updates.name = name.trim();
    updates.slug = slugFor(name);
  }

  if (coverFile && coverFile.size > 0) {
    const logo = await uploadPublicFile(
      `${groupId}/cover_${newId()}.${extensionOf(coverFile)}`,
      coverFile,
    );
    if (logo) updates.logo = logo;
  }

  const currentMeta = parseMetadata(org.metadata) || {};
  const newMeta = {
    ...currentMeta,
    description: description?.trim() || currentMeta.description || "",
    isPrivate: isPrivate,
    autoApprovePosts: autoApprovePosts,
  };
  updates.metadata = JSON.stringify(newMeta);

  await db
    .update(organization)
    .set(updates)
    .where(eq(organization.id, groupId));
}

export async function searchGroupMembers(
  _viewer: Viewer,
  groupId: string,
  query: string,
): Promise<MemberSearchResult[]> {
  if (query.length < 2) return [];

  return db
    .select({
      userId: user.id,
      name: user.name,
      handle: user.handle,
      image: user.image,
    })
    .from(memberTable)
    .innerJoin(user, eq(memberTable.userId, user.id))
    .where(
      and(
        eq(memberTable.organizationId, groupId),
        like(user.handle, `${query.toLowerCase()}%`),
      ),
    )
    .limit(5);
}

// ---- Posts -----------------------------------------------------------------

/**
 * Mint a one-shot signed URL the browser uploads a video straight to, keeping
 * the file out of the API's request body. The path is fixed server-side under
 * the group's own folder, and only members can ask for one.
 */
export async function createVideoUploadUrl(
  viewer: Viewer,
  headers: Headers,
  groupId: string,
  ext: string,
): Promise<VideoUploadTarget> {
  const member = await findMembership(headers, groupId, viewer.id);
  if (!member) {
    fail(403, "Not a member");
  }

  const safeExt = /^[a-z0-9]{1,5}$/i.test(ext) ? ext.toLowerCase() : "mp4";
  const videoId = newId();
  const path = `${groupId}/posts/videos/${videoId}/original.${safeExt}`;

  const { data, error } = await storageBucket().createSignedUploadUrl(path);
  if (error || !data) {
    fail(502, "Could not create an upload URL");
  }

  return {
    videoId,
    bucket: env.SUPABASE_STORAGE_BUCKET,
    path,
    token: data.token,
    publicUrl: publicUrl(path),
  };
}

export async function createPost(
  viewer: Viewer,
  headers: Headers,
  groupId: string,
  formData: FormData,
): Promise<CreatePostResult> {
  const content = formString(formData, "content") || "";
  const imageFiles = formFiles(formData, "images");
  const hasImages = imageFiles.some((f) => f.size > 0);

  // Videos are uploaded straight to Storage from the browser, so the client
  // hands us the finished URLs rather than the files. Accept only URLs under
  // this group's own video folder, so a client can't point a post at
  // arbitrary storage.
  const videos = parsePostVideos(formData.get("videos"), groupId);
  const hasVideos = videos.length > 0;

  if (hasImages && hasVideos) {
    fail(400, "A post can't mix images and videos");
  }

  // Option ids are minted server-side here, so a vote can only ever name an
  // option this server wrote. Throws on a malformed or too-short poll.
  let poll;
  try {
    poll = buildPoll(formData.get("poll"), newId);
  } catch (error) {
    fail(400, error instanceof Error ? error.message : "Invalid poll");
  }

  if (poll && !content.trim()) {
    fail(400, "A poll needs a question");
  }

  if (!content.trim() && !hasImages && !hasVideos) {
    fail(400, "Post content, an image, or a video is required");
  }

  const currentMember = await findMembership(headers, groupId, viewer.id);

  if (!currentMember) {
    fail(403, "Not a member");
  }

  // Admins and subadmins always post directly; other members do too when the
  // group is set to auto-approve posts, otherwise the post waits in the
  // pending queue.
  const [orgRow] = await db
    .select({ metadata: organization.metadata })
    .from(organization)
    .where(eq(organization.id, groupId));
  const autoApprove = !!parseMetadata(orgRow?.metadata)?.autoApprovePosts;
  const approved = isModerator(currentMember.role) || autoApprove;

  const postId = newId();
  const imageUrls = await uploadPostImages(
    imageFiles,
    (file, i) => `${groupId}/posts/${postId}_${i}.${extensionOf(file)}`,
  );

  // The card is fetched here from the post's own text. The composer only says
  // which link it settled on, or an empty value to mean it was dismissed.
  const linkPreview = await resolvePostLinkPreview(
    content,
    formString(formData, "previewUrl"),
  );

  await db.insert(posts).values({
    id: postId,
    groupId,
    userId: viewer.id,
    content: content.trim(),
    images: imageUrls.length > 0 ? JSON.stringify(imageUrls) : null,
    videos: hasVideos ? JSON.stringify(videos) : null,
    linkPreview,
    poll: poll ? JSON.stringify(poll) : null,
    status: approved ? "approved" : "pending",
    createdAt: new Date(),
    approvedAt: approved ? new Date() : null,
  });

  // The poll comes back with the ids the server minted, so the optimistic post
  // the composer already rendered becomes answerable without a refresh.
  return { id: postId, poll: poll ? buildPollResults(poll, {}, null) : null };
}

/**
 * Records the caller's choice on a poll, or moves it if they already answered.
 * There is no way to withdraw a vote — a poll asks which one you pick, not
 * whether you have an opinion.
 *
 * Returns the whole tally rather than a delta, and broadcasts the same thing,
 * so a client that missed an event still lands on the right numbers.
 */
export async function votePoll(
  viewer: Viewer,
  headers: Headers,
  postId: string,
  optionId: string,
): Promise<PollVoteResult> {
  const userId = viewer.id;

  const [post] = await db
    .select({ poll: posts.poll, groupId: posts.groupId, status: posts.status })
    .from(posts)
    .where(eq(posts.id, postId));

  if (!post) {
    fail(404, "Post not found");
  }

  // A poll under review isn't in anyone's feed yet, so a vote on one could
  // only have come from outside the UI.
  if (post.status !== "approved") {
    fail(400, "This poll is not open yet");
  }

  const poll = parsePoll(post.poll);
  if (!poll) {
    fail(400, "This post is not a poll");
  }

  // The client names an option; the server checks it against the options it
  // stored, so a request cannot invent a choice that was never offered.
  if (!poll.options.some((option) => option.id === optionId)) {
    fail(400, "Unknown poll choice");
  }

  // Voting is a member's act — the same bar as posting. Rendering the poll to
  // a visitor of a public group is not permission to answer it.
  const member = await findMembership(headers, post.groupId, userId);
  if (!member) {
    fail(403, "Not a member");
  }

  const now = new Date();

  // One statement, so two fast clicks cannot leave a voter with two rows: the
  // unique index on (post_id, user_id) turns the second into the update.
  await db
    .insert(pollVotes)
    .values({
      id: newId(),
      postId,
      optionId,
      userId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [pollVotes.postId, pollVotes.userId],
      set: { optionId, updatedAt: now },
    });

  const counts = await loadPollCounts(postId);

  publish(groupTopic(post.groupId), {
    kind: "poll-vote",
    postId,
    groupId: post.groupId,
    counts,
    actorId: userId,
  });

  return { counts, votedOptionId: optionId };
}

export async function handlePostApproval(
  viewer: Viewer,
  groupId: string,
  postId: string,
  action: "approve" | "reject",
): Promise<void> {
  await requireModerator(
    groupId,
    viewer.id,
    "Only the admin and subadmins can moderate posts",
  );

  const [post] = await db.select().from(posts).where(eq(posts.id, postId));

  if (!post || post.groupId !== groupId) {
    fail(400, "Invalid post");
  }

  if (action === "approve") {
    await db
      .update(posts)
      .set({ status: "approved", approvedAt: new Date() })
      .where(eq(posts.id, postId));
  } else {
    const commentImages = await commentImageUrlsForPosts([postId]);
    await db.delete(posts).where(eq(posts.id, postId));
    await removeStoredFiles([...parseImages(post.images), ...commentImages]);
  }
}

export async function deletePost(
  viewer: Viewer,
  groupId: string,
  postId: string,
): Promise<void> {
  const [post] = await db
    .select({ images: posts.images, userId: posts.userId })
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.groupId, groupId)));

  if (!post) {
    fail(404, "Post not found");
  }

  if (post.userId !== viewer.id) {
    await requireModerator(
      groupId,
      viewer.id,
      "You can only delete your own posts",
    );
  }

  const commentImages = await commentImageUrlsForPosts([postId]);

  await db
    .delete(posts)
    .where(and(eq(posts.id, postId), eq(posts.groupId, groupId)));

  await removeStoredFiles([...parseImages(post.images), ...commentImages]);
}

export async function editPost(
  viewer: Viewer,
  groupId: string,
  postId: string,
  formData: FormData,
): Promise<EditPostResult> {
  const content = formString(formData, "content");
  const existingUrlsJson = formString(formData, "existingUrls");
  let existingUrls: string[] = [];
  if (existingUrlsJson) {
    try {
      const parsed = JSON.parse(existingUrlsJson);
      if (Array.isArray(parsed)) {
        existingUrls = parsed.filter((u): u is string => typeof u === "string");
      }
    } catch {
      fail(400, "Invalid existingUrls");
    }
  }
  const newFiles = formFiles(formData, "newFiles");

  const [post] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.groupId, groupId)));

  if (!post) {
    fail(404, "Post not found");
  }

  if (post.userId !== viewer.id) {
    fail(403, "You can only edit your own posts");
  }

  const finalContent = content?.trim() || "";

  if (!finalContent && existingUrls.length === 0 && newFiles.length === 0) {
    fail(400, "Post content or an image is required");
  }

  const uploaded = await uploadPostImages(
    newFiles,
    (file) => `${groupId}/posts/${postId}_edit_${newId()}.${extensionOf(file)}`,
  );
  const imageUrls = [...existingUrls, ...uploaded];

  // Re-derived from the edited text: taking a link out has to take its card
  // with it, and swapping in another has to bring the right one.
  const linkPreview = await resolvePostLinkPreview(
    finalContent,
    formString(formData, "previewUrl"),
  );

  await db
    .update(posts)
    .set({
      content: finalContent,
      images: imageUrls.length > 0 ? JSON.stringify(imageUrls) : null,
      linkPreview,
    })
    .where(eq(posts.id, postId));

  return { images: imageUrls, linkPreview: parseLinkPreview(linkPreview) };
}

export async function toggleLikePost(
  viewer: Viewer,
  postId: string,
): Promise<LikeResult> {
  const userId = viewer.id;

  // Needed for both sides of the realtime story: the author is who gets the
  // notification, and the group is the topic the new count is published on.
  const [post] = await db
    .select({ authorId: posts.userId, groupId: posts.groupId })
    .from(posts)
    .where(eq(posts.id, postId));

  if (!post) {
    fail(404, "Post not found");
  }

  // Atomic toggle — no read-then-write window. The DELETE either claims the
  // existing row or reports none (Postgres serializes concurrent deletes on the
  // row lock), and the INSERT cannot duplicate thanks to the unique index on
  // (post_id, user_id).
  const deleted = await db
    .delete(likes)
    .where(and(eq(likes.postId, postId), eq(likes.userId, userId)))
    .returning({ id: likes.id });

  let liked: boolean;
  if (deleted.length > 0) {
    liked = false;
  } else {
    await db
      .insert(likes)
      .values({
        id: newId(),
        postId,
        userId,
        createdAt: new Date(),
      })
      .onConflictDoNothing({ target: [likes.postId, likes.userId] });
    // Either we inserted, or a concurrent request beat us to it. Either way a
    // like row now exists for this user.
    liked = true;
  }

  const likeCount = await getLikeCount(postId);

  // Broadcast straight after reading the total. Doing the notification work
  // first let an older total from an overlapping toggle go out after a newer
  // one, leaving every viewer on a stale count until the next like.
  publish(groupTopic(post.groupId), {
    kind: "post-like",
    postId,
    groupId: post.groupId,
    likeCount,
    actorId: userId,
  });

  // The like itself is already durable. Notification bookkeeping is secondary,
  // so a failure here must not turn a successful like into an error for the
  // person who clicked.
  try {
    const ref = { postId, actorId: userId, recipientId: post.authorId };
    if (liked) await recordPostLikeNotification(ref);
    else await removePostLikeNotification(ref);
  } catch (error) {
    console.error("failed to update like notification", error);
  }

  return { liked, likeCount };
}

export async function getLikeCount(postId: string): Promise<number> {
  const [result] = await db
    .select({ count: count() })
    .from(likes)
    .where(eq(likes.postId, postId));
  return Number(result?.count ?? 0);
}

export async function sharePost(
  viewer: Viewer,
  headers: Headers,
  groupId: string,
  formData: FormData,
): Promise<SharePostResult> {
  const content = formString(formData, "content") || "";
  const originalPostId = formString(formData, "originalPostId");
  const imageFiles = formFiles(formData, "images");

  if (!originalPostId) {
    fail(400, "Missing original post");
  }

  const [original] = await db
    .select()
    .from(posts)
    .where(eq(posts.id, originalPostId));

  if (!original || original.status !== "approved") {
    fail(404, "Original post not found");
  }

  const currentMember = await findMembership(headers, groupId, viewer.id);

  if (!currentMember) {
    fail(403, "Not a member");
  }

  // Mirror createPost: auto-approve for admins and subadmins, and for members
  // too when the group opts into it.
  const [orgRow] = await db
    .select({ metadata: organization.metadata })
    .from(organization)
    .where(eq(organization.id, groupId));
  const autoApprove = !!parseMetadata(orgRow?.metadata)?.autoApprovePosts;
  const approved = isModerator(currentMember.role) || autoApprove;

  const postId = newId();
  const imageUrls = await uploadPostImages(
    imageFiles,
    (file, i) => `${groupId}/posts/${postId}_s_${i}.${extensionOf(file)}`,
  );

  await db.insert(posts).values({
    id: postId,
    groupId: original.groupId,
    userId: viewer.id,
    content: content.trim() || original.content,
    images: imageUrls.length > 0 ? JSON.stringify(imageUrls) : null,
    status: approved ? "approved" : "pending",
    createdAt: new Date(),
    approvedAt: approved ? new Date() : null,
    originalPostId: original.originalPostId || original.id,
  });

  return { id: postId };
}
