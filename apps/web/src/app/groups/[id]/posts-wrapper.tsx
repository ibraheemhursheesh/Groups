"use client";

import { cn, containsArabic } from "@/lib/utils";
import { useState, useTransition } from "react";
import { PostComposer } from "./post-composer";
import { PendingPostsSection } from "./pending-posts-section";
import { PendingRequestsSection } from "./pending-requests-section";
import { PostList } from "./post-list";
import { PostImages } from "./post-images";
import { PostVideo } from "./post-video";
import { PollBlock } from "./poll-block";
import { sendPostEdit } from "./edit-post-dialog";
import { useOnFeedChange } from "./group-feed-bridge";
import { useIsMobile } from "@/components/ui/vaul-drawer";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsPanels,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  addPreviewPost,
  createPost,
  handlePostApproval,
  deletePost,
  removePreviewPost,
  getApprovedPosts,
  handleJoinRequest,
  sharePost,
} from "@/lib/api/browser";
import { parseLinkPreview, type LinkPreview } from "@groupss/shared/links";
import { parseVideos, type PostVideo as PostVideoData } from "@groupss/shared/media";
import { buildPollResults, type PollResults } from "@groupss/shared/poll";

type Post = {
  id: string;
  userId: string;
  userName: string | null;
  userHandle: string | null;
  userImage: string | null;
  content: string;
  images: string[];
  videos: PostVideoData[];
  linkPreview: LinkPreview | null;
  poll: PollResults | null;
  likeCount: number;
  hasLiked: boolean;
  commentCount: number;
  viewCount: number;
  originalPostId: string | null;
  origContent: string | null;
  origImages: string[] | null;
  origVideos: PostVideoData[] | null;
  origUserName: string | null;
  origUserImage: string | null;
  origCreatedAt: Date | null;
  createdAt: Date;
  pickedForPreview?: boolean;
};

type MyPendingPost = {
  id: string;
  content: string;
  images: string[];
  videos: PostVideoData[];
  poll: PollResults | null;
  createdAt: Date;
};

type PendingRequest = {
  id: string;
  userId: string;
  userName: string | null;
  userHandle: string | null;
  userImage: string | null;
  createdAt: Date;
};

export function PostsWrapper({
  groupId,
  canModerate,
  queueTabs = true,
  canPickForPreview = false,
  autoApprovePosts = false,
  currentUserId,
  currentUserName,
  currentUserHandle,
  currentUserImage,
  viewOnly = false,
  initialApprovedPosts,
  initialNextCursor,
  initialPendingPosts,
  initialMyPendingPosts,
  initialPendingRequests,
}: {
  groupId: string;
  /**
   * Admins and subadmins: they may delete any post, and their own posts skip
   * the queue.
   */
  canModerate: boolean;
  /**
   * For moderators on desktop: whether the pending-post and join-request
   * tabs sit above the feed. The admin's live in the settings dialog
   * instead; subadmins, who have no such dialog, keep them here.
   */
  queueTabs?: boolean;
  /**
   * The admin: each post's menu can put it in the group's preview, the posts
   * shown to people thinking of joining.
   */
  canPickForPreview?: boolean;
  /** When true, a member's post is approved on submit rather than queued. */
  autoApprovePosts?: boolean;
  currentUserId: string;
  currentUserName: string | null;
  currentUserHandle: string | null;
  currentUserImage: string | null;
  viewOnly?: boolean;
  initialApprovedPosts: Post[];
  initialNextCursor: string | null;
  initialPendingPosts: Post[];
  initialMyPendingPosts: MyPendingPost[];
  initialPendingRequests: PendingRequest[];
}) {
  // Whether *this* member's new post lands in the feed immediately. Admins and
  // subadmins always bypass the queue; everyone else does too when the group
  // opts in.
  const postsApproved = canModerate || autoApprovePosts;
  const isMobile = useIsMobile();
  const [approvedPosts, setApprovedPosts] = useState(initialApprovedPosts);
  const [pendingPosts, setPendingPosts] = useState(initialPendingPosts);
  const [myPendingPosts, setMyPendingPosts] = useState(initialMyPendingPosts);
  const [pendingRequests, setPendingRequests] = useState(initialPendingRequests);
  const [cursor, setCursor] = useState<string | null>(initialNextCursor);
  const [loadingMore, startLoadMore] = useTransition();

  const handlePostSubmit = (formData: FormData) => {
    // The composer already fetched the card; it rides along for the optimistic
    // post only. What gets stored is whatever the server fetches for
    // `previewUrl`, so a client cannot publish a card of its own making.
    const optimisticPreview = parseLinkPreview(formData.get("previewData"));
    formData.delete("previewData");

    formData.set("groupId", groupId);

    const imageFiles = formData.getAll("images") as File[];
    const optimisticImageUrls = imageFiles
      .filter((f) => f.size > 0)
      .map((f) => URL.createObjectURL(f));
    // The composer already uploaded the video and put its final URL here, so the
    // optimistic post shows the real player straight away.
    const optimisticVideos = parseVideos(formData.get("videos") as string | null);
    const optimisticId = `optimistic-${crypto
      .getRandomValues(new Uint8Array(16))
      .reduce(
        (s, b, i) =>
          s +
          (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
          b.toString(16).padStart(2, "0"),
        "",
      )}`;

    // Placeholder option ids, good only for drawing the empty poll. The real
    // ones are minted server-side and swapped in below — voting on the
    // optimistic copy would name choices no server has heard of.
    const pollJson = formData.get("poll") as string | null;
    const optimisticPoll = pollJson
      ? buildPollResults(
          {
            options: (JSON.parse(pollJson) as string[]).map((text, i) => ({
              id: `optimistic-${i}`,
              text,
            })),
          },
          {},
          null,
        )
      : null;

    if (postsApproved) {
      setApprovedPosts((prev) => [
        {
          id: optimisticId,
          userId: currentUserId,
          userName: currentUserName,
          userHandle: currentUserHandle,
          userImage: currentUserImage,
          content: (formData.get("content") as string)?.trim() || "",
          images: optimisticImageUrls,
          videos: optimisticVideos,
          linkPreview: optimisticPreview,
          poll: optimisticPoll,
          likeCount: 0,
          hasLiked: false,
          commentCount: 0,
          viewCount: 0,
          originalPostId: null,
          origContent: null,
          origImages: null,
          origVideos: null,
          origUserName: null,
          origUserImage: null,
          origCreatedAt: null,
          createdAt: new Date(),
        },
        ...prev,
      ]);
    } else {
      setMyPendingPosts((prev) => [
        {
          id: optimisticId,
          content: (formData.get("content") as string)?.trim() || "",
          images: optimisticImageUrls,
          videos: optimisticVideos,
          poll: optimisticPoll,
          createdAt: new Date(),
        },
        ...prev,
      ]);
    }

    createPost(formData).then((created) => {
      if (!created) return;
      // The poll arrives with the server's option ids, so the post the author
      // is already looking at becomes answerable in place.
      const adopt = <T extends { id: string; poll: PollResults | null }>(
        list: T[],
      ) =>
        list.map((p) =>
          p.id === optimisticId
            ? { ...p, id: created.id, poll: created.poll ?? p.poll }
            : p,
        );
      setApprovedPosts(adopt);
      setMyPendingPosts(adopt);
    });
  };

  // The queues can also be worked from the top of the page (the mobile menu,
  // the desktop settings dialog). What is decided there leaves this feed's
  // queue tabs, and an approved post joins the feed, just as it would had it
  // been approved from the tabs here. Posts found by the search can be
  // deleted, edited and shared from its results, and the feed follows suit.
  useOnFeedChange((change) => {
    if (change.kind === "preview-removed") {
      setPickedForPreview(change.postId, false);
      return;
    }
    if (change.kind === "join-request") {
      setPendingRequests((prev) =>
        prev.filter((r) => r.id !== change.requestId),
      );
      return;
    }
    if (change.kind === "post-deleted") {
      setApprovedPosts((prev) => prev.filter((p) => p.id !== change.postId));
      return;
    }
    if (change.kind === "post-edited") {
      const { postId, content, images, linkPreview } = change;
      setApprovedPosts((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, content, images, linkPreview } : p,
        ),
      );
      return;
    }
    if (change.kind === "post-shared") {
      showShare(change.formData);
      return;
    }
    const { post, action } = change;
    setPendingPosts((prev) => prev.filter((p) => p.id !== post.id));
    if (action !== "approve") return;
    setApprovedPosts((prev) =>
      prev.some((p) => p.id === post.id)
        ? prev
        : [
            {
              ...post,
              userHandle: null,
              likeCount: 0,
              hasLiked: false,
              commentCount: 0,
              viewCount: 0,
              originalPostId: null,
              origContent: null,
              origImages: null,
              origVideos: null,
              origUserName: null,
              origUserImage: null,
              origCreatedAt: null,
            },
            ...prev,
          ],
    );
  });

  const handleApprove = async (postId: string) => {
    const post = pendingPosts.find((p) => p.id === postId);
    setPendingPosts((prev) => prev.filter((p) => p.id !== postId));
    if (post) {
      setApprovedPosts((prev) => [post, ...prev]);
    }
    await handlePostApproval(postId, groupId, "approve");
  };

  const handleReject = async (postId: string) => {
    setPendingPosts((prev) => prev.filter((p) => p.id !== postId));
    await handlePostApproval(postId, groupId, "reject");
  };

  const setPickedForPreview = (postId: string, picked: boolean) =>
    setApprovedPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, pickedForPreview: picked } : p,
      ),
    );

  // Not optimistic: the server may refuse (the preview holds only so many),
  // and the menu waits on this to show why.
  const handleTogglePreview = async (postId: string, picked: boolean) => {
    await (picked ? addPreviewPost : removePreviewPost)(postId, groupId);
    setPickedForPreview(postId, picked);
  };

  const handleDelete = async (postId: string) => {
    setApprovedPosts((prev) => prev.filter((p) => p.id !== postId));
    await deletePost(postId, groupId);
  };

  const handleEdit = async (
    postId: string,
    groupId: string,
    content: string,
    existingUrls: string[],
    newFiles: File[],
    previewUrl: string,
  ) => {
    const optimisticImages = [
      ...existingUrls,
      ...newFiles.filter((f) => f.size > 0).map((f) => URL.createObjectURL(f)),
    ];
    setApprovedPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, content, images: optimisticImages } : p,
      ),
    );
    const saved = await sendPostEdit(
      postId,
      groupId,
      content,
      existingUrls,
      newFiles,
      previewUrl,
    );
    setApprovedPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              content,
              images: saved.images,
              linkPreview: saved.linkPreview,
            }
          : p,
      ),
    );
  };

  const handleShare = (formData: FormData) => {
    showShare(formData);
    sharePost(formData);
  };

  /** Puts the share in the feed, or in "your pending posts", until it's saved. */
  const showShare = (formData: FormData) => {
    const originalPostId = formData.get("originalPostId") as string;
    const content = (formData.get("content") as string) || "";
    const origContent = formData.get("origContent") as string;
    const origImagesJson = formData.get("origImages") as string;
    const origImages = origImagesJson
      ? (JSON.parse(origImagesJson) as string[])
      : [];
    const origUserName = formData.get("origUserName") as string;
    const origUserImage = formData.get("origUserImage") as string;
    const origCreatedAtStr = formData.get("origCreatedAt") as string;

    if (postsApproved) {
      setApprovedPosts((prev) => [
        {
          id: `optimistic-${crypto
            .getRandomValues(new Uint8Array(16))
            .reduce(
              (s, b, i) =>
                s +
                (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
                b.toString(16).padStart(2, "0"),
              "",
            )}`,
          userId: currentUserId,
          userName: currentUserName,
          userHandle: currentUserHandle,
          userImage: currentUserImage,
          content,
          images: [],
          videos: [],
          // A share's card slot is taken by the post it quotes.
          linkPreview: null,
          // Sharing a poll quotes the question; the choices stay answerable on
          // the original, so a share never carries a poll of its own.
          poll: null,
          likeCount: 0,
          hasLiked: false,
          commentCount: 0,
          viewCount: 0,
          originalPostId,
          origContent: origContent ?? null,
          origImages: origImages.length > 0 ? origImages : null,
          origVideos: null,
          origUserName: origUserName ?? null,
          origUserImage: origUserImage ?? null,
          origCreatedAt: origCreatedAtStr ? new Date(origCreatedAtStr) : null,
          createdAt: new Date(),
        },
        ...prev,
      ]);
    } else {
      setMyPendingPosts((prev) => [
        {
          id: `optimistic-${crypto
            .getRandomValues(new Uint8Array(16))
            .reduce(
              (s, b, i) =>
                s +
                (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
                b.toString(16).padStart(2, "0"),
              "",
            )}`,
          content,
          images: [],
          videos: [],
          poll: null,
          createdAt: new Date(),
        },
        ...prev,
      ]);
    }
  };

  const handleApproveRequest = async (requestId: string) => {
    setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
    await handleJoinRequest(requestId, groupId, "approve");
  };

  const handleRejectRequest = async (requestId: string) => {
    setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
    await handleJoinRequest(requestId, groupId, "reject");
  };

  const handleLoadMore = () => {
    if (!cursor) return;
    startLoadMore(async () => {
      const result = await getApprovedPosts(groupId, cursor, 10);
      setApprovedPosts((prev) => [...prev, ...result.posts]);
      setCursor(result.nextCursor);
    });
  };

  const feed = (
    <PostList
      posts={approvedPosts}
      currentUserId={currentUserId}
      canModerate={canModerate}
      groupId={groupId}
      onDelete={handleDelete}
      onEdit={handleEdit}
      onShare={handleShare}
      hasMore={cursor !== null}
      loadingMore={loadingMore}
      onLoadMore={handleLoadMore}
      canVote={!viewOnly}
      // Only this feed needs it: the admin never gets the tabbed layouts
      // below (their queues live in the settings dialog).
      onTogglePreview={canPickForPreview ? handleTogglePreview : undefined}
    />
  );

  // Just the feed, no tabs: on mobile the pending-post, join-request and "your
  // pending posts" tabs move into the group menu at the top of the page, and
  // the admin works the queues from the settings dialog on desktop too.
  if (isMobile || (canModerate && !queueTabs)) {
    return (
      <>
        {!viewOnly && (
          <PostComposer
            groupId={groupId}
            isAdmin={canModerate}
            onOptimisticSubmit={handlePostSubmit}
          />
        )}
        {feed}
      </>
    );
  }

  return (
    <>
      {!viewOnly && !canModerate && (
        <PostComposer
          groupId={groupId}
          isAdmin={canModerate}
          onOptimisticSubmit={handlePostSubmit}
        />
      )}

      {canModerate ? (
        <Tabs defaultValue="posts">
          {/* Hidden below md by CSS as well, so a phone's first paint —
              before useIsMobile has measured — shows no tab strip. */}
          <TabsList className="hidden w-full bg-transparent md:flex">
            <TabsTrigger className="py-2.5" value="posts">
              Posts
            </TabsTrigger>
            {pendingPosts.length > 0 && (
              <TabsTrigger className="py-2.5" value="pending-posts">
                Pending posts ({pendingPosts.length})
              </TabsTrigger>
            )}
            {pendingRequests.length > 0 && (
              <TabsTrigger className="py-2.5" value="requests">
                Join requests ({pendingRequests.length})
              </TabsTrigger>
            )}
          </TabsList>

          <TabsPanels>
            <TabsContent value="posts">
              <PostComposer
                groupId={groupId}
                isAdmin={canModerate}
                onOptimisticSubmit={handlePostSubmit}
              />
              <PostList
                posts={approvedPosts}
                currentUserId={currentUserId}
                canModerate={canModerate}
                groupId={groupId}
                onDelete={handleDelete}
                onEdit={handleEdit}
                onShare={handleShare}
                hasMore={cursor !== null}
                loadingMore={loadingMore}
                onLoadMore={handleLoadMore}
                canVote={!viewOnly}
              />
            </TabsContent>

            {/* A slide with no tab above it is unreachable by press but still
                swipeable into, so the panels come and go with the triggers. */}
            {pendingPosts.length > 0 && (
              <TabsContent value="pending-posts">
                <PendingPostsSection
                  posts={pendingPosts}
                  onApprove={handleApprove}
                  onReject={handleReject}
                />
              </TabsContent>
            )}

            {pendingRequests.length > 0 && (
              <TabsContent value="requests">
                <PendingRequestsSection
                  requests={pendingRequests}
                  onApprove={handleApproveRequest}
                  onReject={handleRejectRequest}
                />
              </TabsContent>
            )}
          </TabsPanels>
        </Tabs>
      ) : myPendingPosts.length > 0 ? (
        <Tabs defaultValue="posts">
          <TabsList className="hidden md:flex">
            <TabsTrigger value="posts">Posts</TabsTrigger>
            <TabsTrigger value="my-pending">
              Your pending posts ({myPendingPosts.length})
            </TabsTrigger>
          </TabsList>

          <TabsPanels>
            <TabsContent value="posts">
              <PostList
                posts={approvedPosts}
                currentUserId={currentUserId}
                canModerate={canModerate}
                groupId={groupId}
                onDelete={handleDelete}
                onEdit={handleEdit}
                onShare={handleShare}
                hasMore={cursor !== null}
                loadingMore={loadingMore}
                onLoadMore={handleLoadMore}
                canVote={!viewOnly}
              />
            </TabsContent>

            <TabsContent value="my-pending">
              <div className="space-y-3">
                {myPendingPosts.map((post) => (
                  <div key={post.id} className="rounded-lg bg-muted/50 p-4">
                    <p
                      dir="auto"
                      className={cn(
                        "text-sm",
                        containsArabic(post.content) && "font-arabic",
                      )}
                    >
                      {post.content}
                    </p>
                    {post.videos.length > 0 ? (
                      <div className="mt-2">
                        <PostVideo video={post.videos[0]} />
                      </div>
                    ) : (
                      <PostImages images={post.images} />
                    )}
                    {/* Nobody can answer a poll that is still awaiting
                        approval, so the author sees the choices, not a ballot. */}
                    {post.poll && (
                      <PollBlock poll={post.poll} canVote={false} className="mt-3" />
                    )}
                  </div>
                ))}
              </div>
            </TabsContent>
          </TabsPanels>
        </Tabs>
      ) : (
        <PostList
          posts={approvedPosts}
          currentUserId={currentUserId}
          canModerate={canModerate}
          groupId={groupId}
              onDelete={handleDelete}
              onEdit={handleEdit}
              onShare={handleShare}
          hasMore={cursor !== null}
          loadingMore={loadingMore}
          onLoadMore={handleLoadMore}
              canVote={!viewOnly}
        />
      )}
    </>
  );
}