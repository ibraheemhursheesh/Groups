"use server";

import { auth } from "@/app/lib/auth";
import { db } from "@/index";
import { joinRequests, posts, user, organization, member as memberTable, likes, pollVotes } from "@/db/schema";
import { eq, and, desc, lt, count, inArray, like } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { uploadGroupCover, supabase, STORAGE_BUCKET } from "@/app/lib/supabase";
import {
  recordPostLikeNotification,
  removePostLikeNotification,
} from "@/app/lib/notifications";
import { publish } from "@/app/lib/realtime-bus";
import { groupTopic } from "@/lib/realtime";
import { newId } from "@/lib/id";
import { resolvePostLinkPreview } from "@/app/lib/link-preview";
import { parseLinkPreview } from "@/lib/links";
import { parseVideos, type PostVideo } from "@/lib/media";
import { loadPollCounts, loadPollResults } from "@/app/lib/polls";
import {
  buildPoll,
  buildPollResults,
  parsePoll,
  unvotedPollResults,
} from "@/lib/poll";

export const createGroup = async (formData: FormData) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const coverFile = formData.get("cover") as File | null;

  if (!name || name.trim().length === 0) {
    throw new Error("Group name is required");
  }

  const groupId = crypto
    .getRandomValues(new Uint8Array(16))
    .reduce(
      (s, b, i) =>
        s +
        (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
        b.toString(16).padStart(2, "0"),
      "",
    );
  let logo: string | undefined;
  if (coverFile && coverFile.size > 0) {
    logo = (await uploadGroupCover(coverFile, groupId)) ?? undefined;
  }

  const result = await auth.api.createOrganization({
    body: {
      name: name.trim(),
      slug:
        name.trim().toLowerCase().replace(/\s+/g, "-") +
        "-" +
        crypto
          .getRandomValues(new Uint8Array(16))
          .reduce(
            (s, b, i) =>
              s +
              (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
              b.toString(16).padStart(2, "0"),
            "",
          )
          .slice(0, 8),
      logo,
      metadata: { description: description?.trim() || "" },
      userId: session.user.id,
    },
  });

  if (!result) {
    throw new Error("Failed to create group");
  }

  redirect(`/groups/${result.id}`);
};

export type HomeGroup = {
  id: string;
  name: string;
  logo: string | null;
};

/**
 * Splits every group into the two home-page tabs: the ones the user is already
 * in, and the ones they could join. "Discover" deliberately includes private
 * groups too — a private group can be joined by request, so hiding it from here
 * left no way to ever find it.
 */
export const listHomeGroups = async (): Promise<{
  joined: HomeGroup[];
  discover: HomeGroup[];
}> => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const allOrgs = await db
    .select({
      id: organization.id,
      name: organization.name,
      logo: organization.logo,
    })
    .from(organization)
    .orderBy(desc(organization.createdAt));

  const memberships = await db
    .select({ organizationId: memberTable.organizationId })
    .from(memberTable)
    .where(eq(memberTable.userId, session.user.id));

  const memberOrgIds = new Set(memberships.map((m) => m.organizationId));

  const joined: HomeGroup[] = [];
  const discover: HomeGroup[] = [];
  for (const org of allOrgs) {
    (memberOrgIds.has(org.id) ? joined : discover).push(org);
  }

  return { joined, discover };
};

export const getApprovedPosts = async (
  groupId: string,
  cursor?: string,
  limit = 10,
) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const conditions = [eq(posts.groupId, groupId), eq(posts.status, "approved")];
  if (cursor) {
    const cursorDate = new Date(cursor);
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
    })
    .from(posts)
    .where(and(...conditions))
    .leftJoin(user, eq(posts.userId, user.id))
    .orderBy(desc(posts.approvedAt))
    .limit(limit + 1);

  const hasMore = result.length > limit;
  const items = hasMore ? result.slice(0, limit) : result;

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
            and(
              eq(likes.userId, session.user.id),
              inArray(likes.postId, postIds),
            ),
          )
      : [];

  const likeCountMap = new Map(
    likeCounts.map((l) => [l.postId, Number(l.count)]),
  );
  const userLikeSet = new Set(userLikes.map((l) => l.postId));

  const pollResults = await loadPollResults(items, session.user.id);

  const posts_list = (items as any[]).map((p) => {
    const orig = p.originalPostId ? origPostMap.get(p.originalPostId) : null;
    return {
      ...p,
      images: parseImages(p.images),
      videos: parseVideos(p.videos),
      linkPreview: parseLinkPreview(p.linkPreview),
      // Already counted, already percentaged — the feed renders a poll without
      // knowing anything about how votes are stored.
      poll: pollResults.get(p.id) ?? null,
      likeCount: likeCountMap.get(p.id) ?? 0,
      hasLiked: userLikeSet.has(p.id),
      origContent: orig?.content ?? p.origContent ?? null,
      origImages: orig
        ? parseImages(orig.images)
        : p.origImages
          ? parseImages(p.origImages)
          : null,
      origVideos: orig
        ? parseVideos(orig.videos)
        : p.origVideos
          ? parseVideos(p.origVideos)
          : null,
      origUserName: orig?.userName ?? p.origUserName ?? null,
      origUserImage: orig?.userImage ?? p.origUserImage ?? null,
      origCreatedAt: orig?.createdAt ?? p.origCreatedAt ?? null,
    };
  });
  const nextCursor = hasMore
    ? (items[items.length - 1].approvedAt?.toISOString() ?? null)
    : null;

  return { posts: posts_list, nextCursor };
};

const parseImages = (images: unknown): string[] => {
  if (!images) return [];
  if (Array.isArray(images)) return images;
  try {
    return JSON.parse(images as string);
  } catch {
    return [];
  }
};

/**
 * Validate the client-supplied `videos` payload for createPost. Each entry's
 * `src` must live under this group's own video folder in Storage, so a caller
 * can't attach a URL it was never granted an upload token for.
 */
const parsePostVideos = (raw: unknown, groupId: string): PostVideo[] => {
  if (typeof raw !== "string" || !raw) return [];
  const base = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(`${groupId}/posts/videos/`).data.publicUrl;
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

const parseMetadata = (metadata: unknown): Record<string, unknown> | null => {
  if (!metadata) return null;
  if (typeof metadata === "object") return metadata as Record<string, unknown>;
  try {
    return JSON.parse(metadata as string);
  } catch {
    return null;
  }
};

export const getGroupPageData = async (groupId: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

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
      headers: await headers(),
      query: { organizationId: groupId },
    });
  } catch {
    // User is not a member — orgResult stays null
  }

  const currentMember = orgResult?.members.find(
    (m) => m.userId === session.user.id,
  );

  const isPublicGroup = !meta?.isPrivate;

  // Fetch the current user's full profile (including Google photo URL)
  const [currentUserProfile] = await db
    .select({ image: user.image, handle: user.handle })
    .from(user)
    .where(eq(user.id, session.user.id));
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
            eq(joinRequests.userId, session.user.id),
          ),
        );

  const pendingRequests =
    currentMember?.role === "admin"
      ? await db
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
      : [];

  const pendingPosts =
    currentMember?.role === "admin"
      ? await db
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
      : [];

  // Use getApprovedPosts for the initial page to get cursor-based pagination
  const { posts: approvedPosts, nextCursor } =
    currentMember || isPublicGroup
      ? await getApprovedPosts(groupId, undefined, 10)
      : { posts: [], nextCursor: null };

  const myPendingPosts = currentMember
    ? await db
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
            eq(posts.userId, session.user.id),
            eq(posts.status, "pending"),
          ),
        )
        .orderBy(desc(posts.createdAt))
    : [];

  const allMembers = (orgResult?.members ?? []).map((m) => ({
    id: m.id,
    userId: m.userId,
    userName: m.user?.name ?? null,
    userImage: m.user?.image ?? null,
    role: m.role as string,
  }));

  return {
    organization: orgResult || org,
    currentMember: currentMember || null,
    currentUserImage,
    currentUserHandle,
    joinRequest: joinRequest || null,
    pendingRequests,
    // A pending poll has no votes yet, so its choices are shown as written —
    // moderation is about the question, not the tally.
    pendingPosts: (pendingPosts as any[]).map((p) => ({
      ...p,
      images: parseImages(p.images),
      videos: parseVideos(p.videos),
      linkPreview: parseLinkPreview(p.linkPreview),
      poll: unvotedPollResults(p.poll),
    })),
    approvedPosts,
    approvedNextCursor: nextCursor,
    myPendingPosts: (myPendingPosts as any[]).map((p) => ({
      ...p,
      images: parseImages(p.images),
      videos: parseVideos(p.videos),
      poll: unvotedPollResults(p.poll),
    })),
    members: allMembers,
  };
};

export const requestToJoin = async (groupId: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const [existing] = await db
    .select()
    .from(joinRequests)
    .where(
      and(
        eq(joinRequests.groupId, groupId),
        eq(joinRequests.userId, session.user.id),
      ),
    );

  if (existing) {
    return;
  }

  const [org] = await db
    .select()
    .from(organization)
    .where(eq(organization.id, groupId));

  if (!org) {
    throw new Error("Group not found");
  }

  const meta = parseMetadata(org.metadata);
  const isPublic = !meta?.isPrivate;

  if (isPublic) {
    await auth.api.addMember({
      body: {
        organizationId: groupId,
        userId: session.user.id,
        role: "member",
      },
    });
  } else {
    await db.insert(joinRequests).values({
      id: crypto
        .getRandomValues(new Uint8Array(16))
        .reduce(
          (s, b, i) =>
            s +
            (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
            b.toString(16).padStart(2, "0"),
          "",
        ),
      groupId,
      userId: session.user.id,
      createdAt: new Date(),
    });
  }
};

export const handleJoinRequest = async (
  requestId: string,
  groupId: string,
  action: "approve" | "reject",
) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const [jr] = await db
    .select()
    .from(joinRequests)
    .where(eq(joinRequests.id, requestId));

  if (!jr || jr.groupId !== groupId) {
    throw new Error("Invalid request");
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
  }
};

export const leaveGroup = async (groupId: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const [memberRecord] = await db
    .select()
    .from(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, groupId),
        eq(memberTable.userId, session.user.id),
      ),
    );

  if (!memberRecord) {
    throw new Error("Not a member of this group");
  }

  if (memberRecord.role === "admin") {
    throw new Error("Admins cannot leave. Delete the group instead.");
  }

  await db
    .delete(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, groupId),
        eq(memberTable.userId, session.user.id),
      ),
    );

  await db
    .delete(joinRequests)
    .where(
      and(
        eq(joinRequests.groupId, groupId),
        eq(joinRequests.userId, session.user.id),
      ),
    );
};

export const deleteGroup = async (groupId: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const groupPosts = await db
    .select({ images: posts.images })
    .from(posts)
    .where(eq(posts.groupId, groupId));

  const bucketPrefix = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const allPaths: string[] = [];
  for (const p of groupPosts) {
    if (!p.images) continue;
    const imageUrls: string[] = JSON.parse(p.images);
    for (const url of imageUrls) {
      const idx = url.indexOf(bucketPrefix);
      if (idx !== -1) allPaths.push(url.slice(idx + bucketPrefix.length));
    }
  }

  await db.delete(posts).where(eq(posts.groupId, groupId));
  await db.delete(joinRequests).where(eq(joinRequests.groupId, groupId));

  if (allPaths.length > 0) {
    await supabase.storage.from(STORAGE_BUCKET).remove(allPaths);
  }

  await auth.api.deleteOrganization({
    headers: await headers(),
    body: {
      organizationId: groupId,
    },
  });

  redirect("/");
};

/**
 * Mint a one-shot signed URL the browser uploads a video straight to, keeping
 * the file out of the server-action body limit. The path is fixed server-side
 * under the group's own folder, and only members can ask for one.
 */
export const createVideoUploadUrl = async (groupId: string, ext: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session) {
    throw new Error("Not authenticated");
  }

  const memberResult = await auth.api.getFullOrganization({
    headers: await headers(),
    query: { organizationId: groupId },
  });
  const isMember = memberResult?.members.some(
    (m) => m.userId === session.user.id,
  );
  if (!isMember) {
    throw new Error("Not a member");
  }

  const safeExt = /^[a-z0-9]{1,5}$/i.test(ext) ? ext.toLowerCase() : "mp4";
  const videoId = newId();
  const path = `${groupId}/posts/videos/${videoId}/original.${safeExt}`;

  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    throw new Error("Could not create an upload URL");
  }

  const { data: pub } = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(path);

  return {
    videoId,
    bucket: STORAGE_BUCKET,
    path,
    token: data.token,
    publicUrl: pub.publicUrl,
  };
};

export const createPost = async (formData: FormData) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const groupId = formData.get("groupId") as string;
  const content = (formData.get("content") as string) || "";
  const imageFiles = formData.getAll("images") as File[];
  const hasImages = imageFiles.some((f) => f.size > 0);

  // Videos are uploaded straight to Storage from the browser (they exceed the
  // server-action body limit), so the client hands us the finished URLs rather
  // than the files. Accept only URLs under this group's own video folder, so a
  // client can't point a post at arbitrary storage.
  const videos = parsePostVideos(formData.get("videos"), groupId);
  const hasVideos = videos.length > 0;

  if (hasImages && hasVideos) {
    throw new Error("A post can't mix images and videos");
  }

  // Option ids are minted server-side here, so a vote can only ever name an
  // option this server wrote. Throws on a malformed or too-short poll.
  const poll = buildPoll(formData.get("poll"), newId);

  if (poll && !content.trim()) {
    throw new Error("A poll needs a question");
  }

  if (!content.trim() && !hasImages && !hasVideos) {
    throw new Error("Post content, an image, or a video is required");
  }

  const memberResult = await auth.api.getFullOrganization({
    headers: await headers(),
    query: { organizationId: groupId },
  });

  const currentMember = memberResult?.members.find(
    (m) => m.userId === session.user.id,
  );

  if (!currentMember) {
    throw new Error("Not a member");
  }

  const isAdmin = currentMember.role === "admin";

  // Admins always post directly; other members do too when the group is set to
  // auto-approve posts, otherwise the post waits in the pending queue.
  const [orgRow] = await db
    .select({ metadata: organization.metadata })
    .from(organization)
    .where(eq(organization.id, groupId));
  const autoApprove = !!parseMetadata(orgRow?.metadata)?.autoApprovePosts;
  const approved = isAdmin || autoApprove;

  const postId = crypto
    .getRandomValues(new Uint8Array(16))
    .reduce(
      (s, b, i) =>
        s +
        (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
        b.toString(16).padStart(2, "0"),
      "",
    );
  const imageUrls: string[] = [];

  for (let i = 0; i < imageFiles.length; i++) {
    const file = imageFiles[i];
    if (file && file.size > 0) {
      const ext = file.name.split(".").pop() || "png";
      const path = `${groupId}/posts/${postId}_${i}.${ext}`;
      const uploadResult = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, {
          contentType: file.type,
          upsert: false,
        });
      if (!uploadResult.error) {
        const { data } = supabase.storage
          .from(STORAGE_BUCKET)
          .getPublicUrl(path);
        imageUrls.push(data.publicUrl);
      }
    }
  }

  // The card is fetched here from the post's own text. The composer only says
  // which link it settled on, or an empty value to mean it was dismissed.
  const linkPreview = await resolvePostLinkPreview(
    content,
    formData.get("previewUrl") as string | null,
  );

  await db.insert(posts).values({
    id: postId,
    groupId,
    userId: session.user.id,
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
};

/**
 * Records the caller's choice on a poll, or moves it if they already answered.
 * There is no way to withdraw a vote — a poll asks which one you pick, not
 * whether you have an opinion.
 *
 * Returns the whole tally rather than a delta, and broadcasts the same thing,
 * so a client that missed an event still lands on the right numbers.
 */
export const votePoll = async (postId: string, optionId: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const userId = session.user.id;

  const [post] = await db
    .select({ poll: posts.poll, groupId: posts.groupId, status: posts.status })
    .from(posts)
    .where(eq(posts.id, postId));

  if (!post) {
    throw new Error("Post not found");
  }

  // A poll under review isn't in anyone's feed yet, so a vote on one could
  // only have come from outside the UI.
  if (post.status !== "approved") {
    throw new Error("This poll is not open yet");
  }

  const poll = parsePoll(post.poll);
  if (!poll) {
    throw new Error("This post is not a poll");
  }

  // The client names an option; the server checks it against the options it
  // stored, so a request cannot invent a choice that was never offered.
  if (!poll.options.some((option) => option.id === optionId)) {
    throw new Error("Unknown poll choice");
  }

  // Voting is a member's act — the same bar as posting. Rendering the poll to
  // a visitor of a public group is not permission to answer it.
  let memberResult = null;
  try {
    memberResult = await auth.api.getFullOrganization({
      headers: await headers(),
      query: { organizationId: post.groupId },
    });
  } catch {
    // Not a member — the lookup itself is refused.
  }

  const isMember = memberResult?.members.some((m) => m.userId === userId);
  if (!isMember) {
    throw new Error("Not a member");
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
};

export const handlePostApproval = async (
  postId: string,
  groupId: string,
  action: "approve" | "reject",
) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const [post] = await db.select().from(posts).where(eq(posts.id, postId));

  if (!post || post.groupId !== groupId) {
    throw new Error("Invalid post");
  }

  if (action === "approve") {
    await db
      .update(posts)
      .set({ status: "approved", approvedAt: new Date() })
      .where(eq(posts.id, postId));
  } else {
    await db.delete(posts).where(eq(posts.id, postId));

    if (post.images) {
      const imageUrls: string[] = JSON.parse(post.images);
      const bucketPrefix = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
      const storagePaths = imageUrls
        .map((url) => {
          const idx = url.indexOf(bucketPrefix);
          return idx !== -1 ? url.slice(idx + bucketPrefix.length) : null;
        })
        .filter((p): p is string => p !== null);

      if (storagePaths.length > 0) {
        await supabase.storage.from(STORAGE_BUCKET).remove(storagePaths);
      }
    }
  }
};

export const deletePost = async (postId: string, groupId: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const [post] = await db
    .select({ images: posts.images })
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.groupId, groupId)));

  await db
    .delete(posts)
    .where(and(eq(posts.id, postId), eq(posts.groupId, groupId)));

  if (post?.images) {
    const imageUrls: string[] = JSON.parse(post.images);
    const bucketPrefix = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
    const storagePaths = imageUrls
      .map((url) => {
        const idx = url.indexOf(bucketPrefix);
        return idx !== -1 ? url.slice(idx + bucketPrefix.length) : null;
      })
      .filter((p): p is string => p !== null);

    if (storagePaths.length > 0) {
      await supabase.storage.from(STORAGE_BUCKET).remove(storagePaths);
    }
  }
};

export const kickMember = async (memberId: string, groupId: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  await auth.api.removeMember({
    headers: await headers(),
    body: {
      organizationId: groupId,
      memberIdOrEmail: memberId,
    },
  });
};

export const editPost = async (formData: FormData) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const postId = formData.get("postId") as string;
  const groupId = formData.get("groupId") as string;
  const content = formData.get("content") as string;
  const existingUrlsJson = formData.get("existingUrls") as string;
  const existingUrls: string[] = existingUrlsJson
    ? JSON.parse(existingUrlsJson)
    : [];
  const newFiles = formData.getAll("newFiles") as File[];

  const [post] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.groupId, groupId)));

  if (!post) {
    throw new Error("Post not found");
  }

  if (post.userId !== session.user.id) {
    throw new Error("You can only edit your own posts");
  }

  const finalContent = content?.trim() || "";

  if (!finalContent && existingUrls.length === 0 && newFiles.length === 0) {
    throw new Error("Post content or an image is required");
  }

  const imageUrls: string[] = [...existingUrls];

  for (const file of newFiles) {
    if (file && file.size > 0) {
      const ext = file.name.split(".").pop() || "png";
      const path = `${groupId}/posts/${postId}_edit_${crypto
        .getRandomValues(new Uint8Array(16))
        .reduce(
          (s, b, i) =>
            s +
            (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
            b.toString(16).padStart(2, "0"),
          "",
        )}.${ext}`;
      const uploadResult = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, {
          contentType: file.type,
          upsert: false,
        });
      if (!uploadResult.error) {
        const { data } = supabase.storage
          .from(STORAGE_BUCKET)
          .getPublicUrl(path);
        imageUrls.push(data.publicUrl);
      }
    }
  }

  // Re-derived from the edited text: taking a link out has to take its card
  // with it, and swapping in another has to bring the right one.
  const linkPreview = await resolvePostLinkPreview(
    finalContent,
    formData.get("previewUrl") as string | null,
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
};

export const updateGroupSettings = async (formData: FormData) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const groupId = formData.get("groupId") as string;
  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const isPrivate = formData.get("isPrivate") === "true";
  const autoApprovePosts = formData.get("autoApprovePosts") === "true";
  const coverFile = formData.get("cover") as File | null;

  const [org] = await db
    .select()
    .from(organization)
    .where(eq(organization.id, groupId));

  if (!org) {
    throw new Error("Group not found");
  }

  const [adminMember] = await db
    .select()
    .from(memberTable)
    .where(
      and(
        eq(memberTable.organizationId, groupId),
        eq(memberTable.userId, session.user.id),
        eq(memberTable.role, "admin"),
      ),
    );

  if (!adminMember) {
    throw new Error("Only the admin can change settings");
  }

  const updates: Record<string, unknown> = {};

  if (name && name.trim().length > 0 && name.trim() !== org.name) {
    updates.name = name.trim();
    updates.slug =
      name.trim().toLowerCase().replace(/\s+/g, "-") +
      "-" +
      crypto
        .getRandomValues(new Uint8Array(16))
        .reduce(
          (s, b, i) =>
            s +
            (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
            b.toString(16).padStart(2, "0"),
          "",
        )
        .slice(0, 8);
  }

  if (coverFile && coverFile.size > 0) {
    const ext = coverFile.name.split(".").pop() || "png";
    const path = `${groupId}/cover_${crypto
      .getRandomValues(new Uint8Array(16))
      .reduce(
        (s, b, i) =>
          s +
          (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
          b.toString(16).padStart(2, "0"),
        "",
      )}.${ext}`;
    const uploadResult = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(path, coverFile, {
        contentType: coverFile.type,
        upsert: false,
      });
    if (!uploadResult.error) {
      const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
      updates.logo = data.publicUrl;
    }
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
    .set(updates as any)
    .where(eq(organization.id, groupId));
};

export const toggleLikePost = async (postId: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const userId = session.user.id;

  // Needed for both sides of the realtime story: the author is who gets the
  // notification, and the group is the topic the new count is published on.
  const [post] = await db
    .select({ authorId: posts.userId, groupId: posts.groupId })
    .from(posts)
    .where(eq(posts.id, postId));

  if (!post) {
    throw new Error("Post not found");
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

  publish(groupTopic(post.groupId), {
    kind: "post-like",
    postId,
    groupId: post.groupId,
    likeCount,
    actorId: userId,
  });

  return { liked, likeCount };
};

async function getLikeCount(postId: string): Promise<number> {
  const [result] = await db
    .select({ count: count() })
    .from(likes)
    .where(eq(likes.postId, postId));
  return Number(result?.count ?? 0);
}

export const sharePost = async (formData: FormData) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  const groupId = formData.get("groupId") as string;
  const content = (formData.get("content") as string) || "";
  const originalPostId = formData.get("originalPostId") as string;
  const imageFiles = formData.getAll("images") as File[];
  const hasImages = imageFiles.some((f) => f.size > 0);

  if (!originalPostId) {
    throw new Error("Missing original post");
  }

  const [original] = await db
    .select()
    .from(posts)
    .where(eq(posts.id, originalPostId));

  if (!original || original.status !== "approved") {
    throw new Error("Original post not found");
  }

  const memberResult = await auth.api.getFullOrganization({
    headers: await headers(),
    query: { organizationId: groupId },
  });

  const currentMember = memberResult?.members.find(
    (m) => m.userId === session.user.id,
  );

  if (!currentMember) {
    throw new Error("Not a member");
  }

  const isAdmin = currentMember.role === "admin";

  // Mirror createPost: auto-approve for admins, and for members too when the
  // group opts into it.
  const [orgRow] = await db
    .select({ metadata: organization.metadata })
    .from(organization)
    .where(eq(organization.id, groupId));
  const autoApprove = !!parseMetadata(orgRow?.metadata)?.autoApprovePosts;
  const approved = isAdmin || autoApprove;

  const postId = crypto
    .getRandomValues(new Uint8Array(16))
    .reduce(
      (s, b, i) =>
        s +
        (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
        b.toString(16).padStart(2, "0"),
      "",
    );
  const imageUrls: string[] = [];
  for (let i = 0; i < imageFiles.length; i++) {
    const file = imageFiles[i];
    if (file && file.size > 0) {
      const ext = file.name.split(".").pop() || "png";
      const path = `${groupId}/posts/${postId}_s_${i}.${ext}`;
      const uploadResult = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, {
          contentType: file.type,
          upsert: false,
        });
      if (!uploadResult.error) {
        const { data } = supabase.storage
          .from(STORAGE_BUCKET)
          .getPublicUrl(path);
        imageUrls.push(data.publicUrl);
      }
    }
  }

  await db.insert(posts).values({
    id: postId,
    groupId: original.groupId,
    userId: session.user.id,
    content: content.trim() || original.content,
    images: imageUrls.length > 0 ? JSON.stringify(imageUrls) : null,
    status: approved ? "approved" : "pending",
    createdAt: new Date(),
    approvedAt: approved ? new Date() : null,
    originalPostId: original.originalPostId || original.id,
  });

  return postId;
};

export const searchGroupMembers = async (groupId: string, query: string) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  if (query.length < 2) return [];

  const results = await db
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

  return results;
};