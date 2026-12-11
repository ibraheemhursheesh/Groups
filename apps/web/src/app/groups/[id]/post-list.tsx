"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from "react";
import { useVirtualizer, useWindowVirtualizer } from "@tanstack/react-virtual";
import { MessageCircle, MoreHorizontal } from "lucide-react";
import { LikeButton } from "@/components/like-button";
import { ViewCount } from "@/components/view-count";
import { usePostViewRef } from "@/lib/post-views";
import { timeAgo, containsArabic } from "@/lib/utils";
import { PostImages } from "./post-images";
import { PostVideo } from "./post-video";
import type { PostVideo as PostVideoData } from "@groupss/shared/media";
import { PostActionMenu } from "./post-action-menu";
import { EditPostDialog } from "./edit-post-dialog";
import { ShareDialog } from "./share-dialog";
import { votePoll } from "@/lib/api/browser";
import { useLikeRequests } from "@/lib/use-like-requests";
import { useRouter } from "next/navigation";
import { MentionContent } from "@/components/mention-content";
import { LinkPreviewCard } from "@/components/link-preview-card";
import type { LinkPreview } from "@groupss/shared/links";
import { PollBlock } from "./poll-block";
import {
  applyOptimisticVote,
  applyPollCounts,
  type PollResults,
} from "@groupss/shared/poll";
import { useRealtimeEvents } from "@/components/realtime-provider";

const TRUNCATE_LENGTH = 300;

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
  /** Absent on a post made on this page, which no one has picked yet. */
  pickedForPreview?: boolean;
};

export type PostListHandle = {
  /**
   * Brings a post's like and poll up to date with what the viewer did to it
   * elsewhere (on its page): those live in the list's own state, which takes
   * precedence over the post as passed in.
   */
  syncPost: (
    postId: string,
    state: { liked: boolean; likeCount: number; poll: PollResults | null },
  ) => void;
};

export function PostList({
  ref,
  posts,
  currentUserId,
  canModerate,
  groupId,
  onDelete,
  onEdit,
  onShare,
  hasMore,
  loadingMore,
  onLoadMore,
  canVote = true,
  onTogglePreview,
  scrollContainerRef,
  onOpenPost,
}: {
  ref?: Ref<PostListHandle>;
  posts: Post[];
  currentUserId: string;
  /** Admins and subadmins may delete anyone's post. */
  canModerate: boolean;
  groupId: string;
  onDelete: (postId: string) => void;
  onEdit: (
    postId: string,
    groupId: string,
    content: string,
    existingUrls: string[],
    newFiles: File[],
    previewUrl: string,
  ) => Promise<void>;
  onShare: (formData: FormData) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  /** False for a visitor browsing a public group they have not joined. */
  canVote?: boolean;
  /**
   * The admin only: puts a post in the group's preview or takes it out,
   * offered from each post's menu. Rejects with the reason when refused.
   */
  onTogglePreview?: (postId: string, picked: boolean) => Promise<void>;
  /**
   * The element the list scrolls in, when that isn't the window (a sheet).
   * Fixed for the list's lifetime.
   */
  scrollContainerRef?: RefObject<HTMLElement | null>;
  /** Opens a post in place, rather than going to its page. */
  onOpenPost?: (postId: string) => void;
}) {
  const router = useRouter();
  const listRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [likeStates, setLikeStates] = useState<Map<string, { liked: boolean; count: number }>>(new Map());
  const likeStatesRef = useRef(likeStates);
  likeStatesRef.current = likeStates;
  const likeRequests = useLikeRequests();
  // Counts each post as seen once it has stayed on screen a moment.
  const postViewRef = usePostViewRef();
  // Poll tallies live up here rather than inside each row, because the list is
  // virtualized: a row that scrolls out and back would otherwise remount onto
  // the props it started with and lose every vote since.
  const [pollStates, setPollStates] = useState<Map<string, PollResults>>(
    new Map(),
  );
  const pollStatesRef = useRef(pollStates);
  pollStatesRef.current = pollStates;
  const postsRef = useRef(posts);
  postsRef.current = posts;

  // Live view totals, kept up here for the same reason as poll tallies.
  const [viewCounts, setViewCounts] = useState<Map<string, number>>(new Map());
  // Views only rise, so whichever number is larger — the post's own or the
  // latest event's — is the current one.
  const viewCountOf = (post: Post) =>
    Math.max(viewCounts.get(post.id) ?? 0, post.viewCount);

  const pollOf = (post: Post) => pollStatesRef.current.get(post.id) ?? post.poll;

  const setPoll = (postId: string, results: PollResults) =>
    setPollStates((prev) => new Map(prev).set(postId, results));

  // Someone liked a post, or answered a poll, that's on screen. Both events
  // carry the authoritative totals rather than a delta, so writing them
  // straight into the optimistic overlay also repairs drift from a missed one.
  useRealtimeEvents(
    useCallback((event) => {
      if (event.kind === "post-like") {
        const post = postsRef.current.find((p) => p.id === event.postId);
        if (!post) return;
        // The viewer's own clicks on this post are still being answered, and
        // this may be one of them coming back late: applying it would undo a
        // newer click. The last answer brings in everyone's likes instead.
        if (likeRequests.isPending(event.postId)) return;

        setLikeStates((prev) => {
          const next = new Map(prev);
          const current = next.get(event.postId);
          next.set(event.postId, {
            // Only this user's own click can change whether *they* liked it.
            liked: current?.liked ?? post.hasLiked,
            count: event.likeCount,
          });
          return next;
        });
        return;
      }

      if (event.kind === "poll-vote") {
        const post = postsRef.current.find((p) => p.id === event.postId);
        if (!post) return;
        const current = pollStatesRef.current.get(event.postId) ?? post.poll;
        if (!current) return;

        // The broadcast has no idea who *this* viewer voted for, so their own
        // choice is carried over untouched.
        setPoll(event.postId, applyPollCounts(current, event.counts));
        return;
      }

      // The connection carries every group the viewer is in; only this
      // group's posts can be on screen here.
      if (event.kind === "post-views" && event.groupId === groupId) {
        const onScreen = new Set(postsRef.current.map((p) => p.id));
        setViewCounts((prev) => {
          let next: Map<string, number> | null = null;
          for (const [postId, count] of Object.entries(event.counts)) {
            if (!onScreen.has(postId) || count <= (prev.get(postId) ?? 0)) continue;
            next ??= new Map(prev);
            next.set(postId, count);
          }
          return next ?? prev;
        });
      }
    }, [likeRequests, groupId]),
  );

  useImperativeHandle(
    ref,
    () => ({
      syncPost: (postId, { liked, likeCount, poll }) => {
        setLikeStates((prev) =>
          new Map(prev).set(postId, { liked, count: likeCount }),
        );
        if (poll) setPoll(postId, poll);
      },
    }),
    [],
  );

  // Where the list starts within what scrolls: the page, or the container.
  const scrollMargin = (() => {
    const list = listRef.current;
    if (!list) return 0;
    const container = scrollContainerRef?.current;
    if (!container) return list.offsetTop;
    return (
      list.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop
    );
  })();
  const virtualizerOptions = {
    count: posts.length,
    estimateSize: () => 300,
    overscan: 3,
    scrollMargin,
    getItemKey: (index: number) => posts[index].id,
  };
  // Both are set up, so the hooks keep their order; only the one for where
  // this list scrolls is enabled.
  const windowVirtualizer = useWindowVirtualizer({
    ...virtualizerOptions,
    enabled: !scrollContainerRef,
  });
  const containerVirtualizer = useVirtualizer({
    ...virtualizerOptions,
    enabled: !!scrollContainerRef,
    getScrollElement: () => scrollContainerRef?.current ?? null,
  });
  const virtualizer = scrollContainerRef ? containerVirtualizer : windowVirtualizer;

  const openPost = (postId: string) => {
    if (onOpenPost) onOpenPost(postId);
    else router.push(`/groups/${groupId}/post/${postId}`);
  };

  const virtualItems = virtualizer.getVirtualItems();
  const lastVirtualItemIndex = virtualItems[virtualItems.length - 1]?.index;

  useEffect(() => {
    if (lastVirtualItemIndex === undefined) return;
    if (!hasMore || loadingMore) return;
    if (lastVirtualItemIndex >= posts.length - 3) {
      onLoadMore?.();
    }
  }, [lastVirtualItemIndex, hasMore, loadingMore, posts.length, onLoadMore]);

  const handleLike = (post: Post) => {
    const optimistic = likeStatesRef.current.get(post.id);
    const liked = optimistic?.liked ?? post.hasLiked;
    const currentCount = optimistic?.count ?? post.likeCount;

    setLikeStates((prev) => {
      const next = new Map(prev);
      next.set(post.id, {
        liked: !liked,
        count: liked ? currentCount - 1 : currentCount + 1,
      });
      return next;
    });
    likeRequests.toggle(post.id, {
      // Undo this one click. Toggles commute, so this is right even when
      // other clicks on the post are still waiting.
      onFailed: () =>
        setLikeStates((prev) => {
          const current = prev.get(post.id);
          if (!current) return prev;
          return new Map(prev).set(post.id, {
            liked: !current.liked,
            count: current.liked ? current.count - 1 : current.count + 1,
          });
        }),
      onSettled: (result) =>
        setLikeStates((prev) =>
          new Map(prev).set(post.id, { liked: result.liked, count: result.likeCount }),
        ),
    });
  };

  const handleVote = (post: Post, optionId: string) => {
    const current = pollOf(post);
    if (!current) return;

    const optimistic = applyOptimisticVote(current, optionId);
    // Re-picking the option you already hold changes nothing worth a round trip.
    if (optimistic === current) return;

    setPoll(post.id, optimistic);

    votePoll(post.id, optionId)
      .then(({ counts, votedOptionId }) =>
        setPoll(post.id, applyPollCounts(optimistic, counts, votedOptionId)),
      )
      // A vote the server refused — not a member, poll pulled — must not leave
      // a phantom bar behind.
      .catch(() => setPoll(post.id, current));
  };

  if (posts.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">No posts yet.</p>
    );
  }

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div>
      <div ref={listRef}>
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {virtualItems.map((virtualItem) => {
            const post = posts[virtualItem.index];
            const truncated =
              post.content.length > TRUNCATE_LENGTH && !expanded.has(post.id);
            const displayContent = truncated
              ? post.content.slice(0, TRUNCATE_LENGTH) + "..."
              : post.content;
            const isOwner = post.userId === currentUserId;

            return (
              <div
                key={virtualItem.key}
                data-index={virtualItem.index}
                ref={virtualizer.measureElement}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualItem.start - virtualizer.options.scrollMargin}px)`,
                }}
              >
                {/* Laid out like a Bluesky feed row: a divider rather than a
                    card, the avatar in its own column, and everything else
                    (header, text, media, actions) in the column beside it. */}
                <div
                  ref={postViewRef}
                  data-post-id={post.id}
                  className="flex cursor-pointer gap-2.5 border-t pt-2.5 pb-2"
                  onClick={(e) => {
                      const target = e.target as HTMLElement;
                      // Drawers, dialogs and dropdowns portal to <body>, so their
                      // DOM node sits outside this card even though React still
                      // bubbles their click up to here. Anything whose target
                      // isn't physically inside the card is one of those — bail so
                      // dismissing a post's action/share drawer never navigates.
                      if (!e.currentTarget.contains(target)) return;
                      if (target.closest("button, a")) return;
                      openPost(post.id);
                    }}
                  >
                  {post.userHandle ? (
                    // The name beside it is the same link, so this one stays out
                    // of the tab order and away from screen readers.
                    <a
                      href={`/profile/${post.userHandle}`}
                      aria-hidden
                      tabIndex={-1}
                      className="shrink-0 self-start"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Avatar name={post.userName || post.userId} image={post.userImage} />
                    </a>
                  ) : (
                    <Avatar name={post.userName || post.userId} image={post.userImage} />
                  )}

                  <div className="min-w-0 flex-1">
                    {/* Name, handle and time share one line; a long name or
                        handle is cut short before the time is. */}
                    <div className="flex items-center gap-1 pb-1 text-[15px] leading-[17px]">
                      <span className="min-w-0 truncate">
                        {post.userHandle ? (
                          <a
                            href={`/profile/${post.userHandle}`}
                            className="font-semibold hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {post.userName || post.userId}
                          </a>
                        ) : (
                          <span className="font-semibold">{post.userName || post.userId}</span>
                        )}
                        {post.userHandle && (
                          <span className="text-muted-foreground"> @{post.userHandle}</span>
                        )}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                        · {timeAgo(new Date(post.createdAt))}
                      </span>
                    </div>

                    {post.originalPostId ? (
                      <>
                        {post.content && (
                          <p dir="auto" className={`text-[15px] leading-5 whitespace-pre-wrap break-words${containsArabic(post.content) ? " font-arabic" : ""}`}><MentionContent content={post.content} /></p>
                        )}
                        <div className="mt-2.5 rounded-xl border p-3">
                          {post.origContent !== null ? (
                            <>
                              <div className="flex items-center gap-1.5 text-[15px] leading-[17px]">
                                <Avatar name={post.origUserName || ""} image={post.origUserImage} size="small" />
                                <span className="min-w-0 truncate font-semibold">{post.origUserName}</span>
                                {post.origCreatedAt && (
                                  <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                                    · {timeAgo(new Date(post.origCreatedAt))}
                                  </span>
                                )}
                              </div>
                              {post.origContent && (
                                <p dir="auto" className={`mt-1.5 text-[15px] leading-5 whitespace-pre-wrap break-words${containsArabic(post.origContent) ? " font-arabic" : ""}`}><MentionContent content={post.origContent} /></p>
                              )}
                              {post.origVideos && post.origVideos.length > 0 ? (
                                <div className="mt-2.5 overflow-hidden rounded-xl">
                                  <PostVideo video={post.origVideos[0]} />
                                </div>
                              ) : post.origImages && post.origImages.length > 0 ? (
                                <PostImages images={post.origImages} className="mt-2.5 justify-start rounded-xl" />
                              ) : null}
                            </>
                          ) : (
                            <p className="text-sm text-muted-foreground italic">
                              This post has been deleted.
                            </p>
                          )}
                        </div>
                      </>
                    ) : (
                      post.content && (
                        <p dir="auto" className={`text-[15px] leading-5 whitespace-pre-wrap break-words${containsArabic(post.content) ? " font-arabic" : ""}`}>
                          <MentionContent content={displayContent} />
                          {post.content.length > TRUNCATE_LENGTH && (
                            <button
                              onClick={() => toggleExpand(post.id)}
                              className="ml-1 text-primary hover:underline"
                            >
                              {truncated ? "Read more" : "Show less"}
                            </button>
                          )}
                        </p>
                      )
                    )}

                    {post.videos.length > 0 ? (
                      <div className="mt-2.5 overflow-hidden rounded-xl">
                        <PostVideo video={post.videos[0]} />
                      </div>
                    ) : (
                      <PostImages images={post.images} className="mt-2.5 justify-start rounded-xl" />
                    )}

                    {(pollStates.get(post.id) ?? post.poll) && (
                      <PollBlock
                        poll={pollStates.get(post.id) ?? post.poll!}
                        onVote={(optionId) => handleVote(post, optionId)}
                        canVote={canVote && !post.id.startsWith("optimistic-")}
                        className="mt-2.5"
                      />
                    )}

                    {post.linkPreview && (
                      <LinkPreviewCard preview={post.linkPreview} className="mt-2.5" />
                    )}

                    {/* Comment, share, like and views each take an equal slot
                        on the left; the menu sits alone on the right. The -ml
                        lines the first icon up with the text above, past the
                        button's padding. */}
                    <div className="-ml-1.5 mt-0.5 flex items-center justify-between gap-3 pt-0.5 text-muted-foreground">
                      <div className="flex flex-1 items-center">
                        <div className="flex-1">
                          <button
                            type="button"
                            onClick={() => openPost(post.id)}
                            aria-label={`Comments (${post.commentCount})`}
                            className="flex items-center gap-1 rounded-full p-[5px] text-[13px] leading-[17px] transition-colors hover:bg-[#eee]"
                          >
                            <MessageCircle className="size-[18px]" />
                            {post.commentCount > 0 && (
                              <span className="tabular-nums">{post.commentCount}</span>
                            )}
                          </button>
                        </div>
                        <div className="flex-1">
                          <ShareDialog
                            originalPostId={post.originalPostId || post.id}
                            originalPost={post.originalPostId ? {
                              userName: post.origUserName ?? post.userName,
                              userImage: post.origUserImage ?? post.userImage,
                              content: post.origContent ?? post.content,
                              images: post.origImages ?? post.images,
                              createdAt: post.origCreatedAt ?? post.createdAt,
                            } : {
                              userName: post.userName,
                              userImage: post.userImage,
                              content: post.content,
                              images: post.images,
                              createdAt: post.createdAt,
                            }}
                            groupId={groupId}
                            onShare={onShare}
                          />
                        </div>
                        <div className="flex-1">
                          <LikeButton
                            liked={likeStates.get(post.id)?.liked ?? post.hasLiked}
                            count={likeStates.get(post.id)?.count ?? post.likeCount}
                            onToggle={() => handleLike(post)}
                            iconClassName="size-[18px]"
                            className="rounded-full p-[5px] text-[13px] leading-[17px] transition-colors hover:bg-[#eee]"
                          />
                        </div>
                        <div className="flex-1">
                          <ViewCount
                            count={viewCountOf(post)}
                            iconClassName="size-[18px]"
                            className="p-[5px] text-[13px] leading-[17px]"
                          />
                        </div>
                      </div>
                      <PostActionMenu
                        // Not until the server has the post.
                        preview={
                          onTogglePreview && !post.id.startsWith("optimistic-")
                            ? {
                                picked: !!post.pickedForPreview,
                                onToggle: () =>
                                  onTogglePreview(post.id, !post.pickedForPreview),
                              }
                            : undefined
                        }
                        postUrl={`/groups/${groupId}/post/${post.id}`}
                        canEdit={isOwner}
                        canDelete={canModerate || isOwner}
                        onEdit={() => setEditingPost(post)}
                        onDelete={() => onDelete(post.id)}
                        trigger={
                          <button type="button" aria-label="More options" className="rounded-full p-[5px] transition-colors hover:bg-[#eee]">
                            <MoreHorizontal className="size-[18px]" />
                          </button>
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {editingPost && (
        <EditPostDialog
          open
          onOpenChange={() => setEditingPost(null)}
          postId={editingPost.id}
          groupId={groupId}
          initialContent={editingPost.content}
          initialImages={editingPost.images}
          initialLinkPreview={editingPost.linkPreview}
          onSave={onEdit}
        />
      )}

      {hasMore && loadingMore && (
        <div className="flex justify-center py-4">
          <p className="text-xs text-muted-foreground">Loading more...</p>
        </div>
      )}
    </div>
  );
}

/** A round profile picture, or the name's first letter when there is none. */
function Avatar({
  name,
  image,
  size = "regular",
}: {
  name: string;
  image: string | null;
  /** "small" is the 16px one in a shared post's header. */
  size?: "regular" | "small";
}) {
  const box = size === "small" ? "size-4 text-[9px]" : "size-[42px] text-sm";
  return image ? (
    <img src={image} alt="" className={`${box} shrink-0 rounded-full object-cover`} />
  ) : (
    <div
      className={`${box} flex shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground`}
    >
      {name.charAt(0).toUpperCase()}
    </div>
  );
}
