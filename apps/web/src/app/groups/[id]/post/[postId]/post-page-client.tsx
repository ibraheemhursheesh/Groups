"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import { ArrowLeft, MessageCircle, Repeat2, Bookmark, Share, MoreHorizontal } from "lucide-react";
import { timeAgo, containsArabic, formatCount } from "@/lib/utils";
import { usePostPageView } from "@/lib/post-views";
import { viewsLabel } from "@/components/view-count";
import { PostImages } from "../../post-images";
import { PostVideo } from "../../post-video";
import type { PostVideo as PostVideoData } from "@groupss/shared/media";
import { votePoll } from "@/lib/api/browser";
import { useLikeRequests } from "@/lib/use-like-requests";
import { createComment } from "@/lib/api/browser";
import { CommentList } from "./comment-list";
import { ReplyComposer } from "./reply-composer";
import Link from "next/link";
import { MentionContent } from "@/components/mention-content";
import { LinkPreviewCard } from "@/components/link-preview-card";
import type { LinkPreview } from "@groupss/shared/links";
import { PollBlock } from "../../poll-block";
import {
  applyOptimisticVote,
  applyPollCounts,
  type PollResults,
} from "@groupss/shared/poll";
import { useRealtimeEvents } from "@/components/realtime-provider";
import { LikeButton } from "@/components/like-button";
import { AnimatedCount, canAnimate } from "@/components/animated-count";

type Comment = {
  id: string;
  postId: string;
  userId: string;
  userName: string | null;
  userHandle: string | null;
  userImage: string | null;
  content: string;
  images: string[];
  parentId: string | null;
  createdAt: Date;
  likeCount: number;
  hasLiked: boolean;
  replyCount: number;
};

type Post = {
  id: string;
  groupId: string;
  userId: string;
  userName: string | null;
  userHandle: string | null;
  userImage: string | null;
  content: string;
  images: string[];
  videos: PostVideoData[];
  linkPreview: LinkPreview | null;
  poll: PollResults | null;
  createdAt: Date;
  likeCount: number;
  hasLiked: boolean;
  viewCount: number;
  originalPostId: string | null;
  origContent: string | null;
  origImages: string[] | null;
  origVideos: PostVideoData[] | null;
  origUserName: string | null;
  origUserImage: string | null;
  origCreatedAt: Date | null;
};

/** What the viewer can change about the post from its page. */
export type PostPageState = {
  liked: boolean;
  likeCount: number;
  poll: PollResults | null;
  /** Comments on the post itself, as the feed counts them. */
  commentCount: number;
  viewCount: number;
};

function formatFullDate(date: Date) {
  const d = new Date(date);
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  const h = hours % 12 || 12;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${h}:${minutes} ${ampm} · ${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function PostPageClient({
  groupId,
  post,
  initialComments,
  currentUserId,
  currentUserName,
  currentUserHandle,
  currentUserImage,
  highlightCommentId = null,
  highlightThreadId = null,
  embedded,
  onStateChange,
}: {
  groupId: string;
  post: Post;
  initialComments: Comment[];
  currentUserId: string;
  currentUserName: string | null;
  currentUserHandle: string | null;
  currentUserImage: string | null;
  highlightCommentId?: string | null;
  highlightThreadId?: string | null;
  /**
   * Shown inside a sheet or dialog (the group's search) instead of as a page:
   * the arrow calls `onBack` rather than linking to the group, and the post
   * scrolls within the space it is given rather than the window.
   */
  embedded?: {
    onBack: () => void;
    /**
     * "docked" keeps the reply box in view at the bottom (a phone's sheet);
     * "inline" leaves it under the post, as on a wide screen.
     */
    composer: "docked" | "inline";
  };
  /** Told the post's state on arrival and whenever the viewer changes it. */
  onStateChange?: (state: PostPageState) => void;
}) {
  const [liked, setLiked] = useState(post.hasLiked);
  const [likeCount, setLikeCount] = useState(post.likeCount);
  const likedRef = useRef(liked);
  likedRef.current = liked;
  const likeRequests = useLikeRequests();
  // When the user last clicked the heart: rolls the like count in the stats
  // row. Counts that arrive live from other people just update.
  const [likeRollKey, setLikeRollKey] = useState(0);
  // Keeps the stats row up while "1 like" rolls away on an unlike, when the
  // row would otherwise disappear at once (no likes and no replies left).
  const [likeRollingOut, setLikeRollingOut] = useState(false);
  const [poll, setPoll] = useState(post.poll);
  const [viewCount, setViewCount] = useState(post.viewCount);
  const [commentsList, setCommentsList] = useState(initialComments);
  const [newRepliesMap, setNewRepliesMap] = useState<Record<string, Comment[]>>({});
  // `id` is the comment being answered (its author gets the notification);
  // `threadId` is the top-level comment the reply will appear under.
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    threadId: string;
    userName: string;
  } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  usePostPageView(post.id);

  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const commentCount = commentsList.length;
  useEffect(() => {
    onStateChangeRef.current?.({ liked, likeCount, poll, commentCount, viewCount });
  }, [liked, likeCount, poll, commentCount, viewCount]);

  // Live totals for this one post. What is personal — whether *you* liked it,
  // which choice *you* picked — stays local and is never overwritten here.
  useRealtimeEvents(
    useCallback(
      (event) => {
        if (event.kind === "post-like" && event.postId === post.id) {
          // The viewer's own clicks are still being answered, and this may be
          // one of them coming back late: applying it would undo a newer
          // click. The last answer brings in everyone's likes instead.
          if (!likeRequests.isPending(post.id)) setLikeCount(event.likeCount);
          return;
        }
        if (event.kind === "poll-vote" && event.postId === post.id) {
          setPoll((prev) => (prev ? applyPollCounts(prev, event.counts) : prev));
          return;
        }
        if (event.kind === "post-views") {
          const count = event.counts[post.id];
          // Views only rise: a smaller total is an older one arriving late.
          if (count !== undefined) setViewCount((prev) => Math.max(prev, count));
        }
      },
      [post.id, likeRequests],
    ),
  );

  const handleLike = () => {
    setLiked((prev) => !prev);
    setLikeCount((prev) => (liked ? prev - 1 : prev + 1));
    setLikeRollKey(performance.now());
    if (liked && likeCount === 1 && canAnimate()) setLikeRollingOut(true);
    likeRequests.toggle(post.id, {
      // Undo this one click. Toggles commute, so this is right even when
      // other clicks are still waiting.
      onFailed: () => {
        const wasLiked = likedRef.current;
        setLiked(!wasLiked);
        setLikeCount((count) => (wasLiked ? count - 1 : count + 1));
      },
      onSettled: (result) => {
        setLiked(result.liked);
        setLikeCount(result.likeCount);
      },
    });
  };

  const handleVote = (optionId: string) => {
    if (!poll) return;
    const previous = poll;
    const optimistic = applyOptimisticVote(previous, optionId);
    if (optimistic === previous) return;

    setPoll(optimistic);
    votePoll(post.id, optionId)
      .then(({ counts, votedOptionId }) =>
        setPoll(applyPollCounts(optimistic, counts, votedOptionId)),
      )
      .catch(() => setPoll(previous));
  };

  /**
   * Shows the comment at once, then saves it. If saving fails the comment is
   * taken back out and the error rethrown, so the composer can restore the
   * draft; the reply target comes back with it.
   */
  const handleSubmitComment = async (text: string, images: File[]) => {
    const replyTarget = replyingTo;
    const parentId = replyTarget?.threadId;
    // The server's copy brings the stored URLs; until then the comment shows
    // the picked files themselves.
    const localImageUrls = images.map((file) => URL.createObjectURL(file));
    const optimisticId = `optimistic-${crypto
      .getRandomValues(new Uint8Array(16))
      .reduce(
        (s, b, i) =>
          s +
          (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") +
          b.toString(16).padStart(2, "0"),
        "",
      )}`;
    const optimistic: Comment = {
      id: optimisticId,
      postId: post.id,
      userId: currentUserId,
      userName: currentUserName,
      userHandle: currentUserHandle,
      userImage: currentUserImage,
      content: text,
      images: localImageUrls,
      parentId: parentId || null,
      createdAt: new Date(),
      likeCount: 0,
      hasLiked: false,
      replyCount: 0,
    };

    if (parentId) {
      setNewRepliesMap((prev) => ({
        ...prev,
        [parentId]: [...(prev[parentId] || []), optimistic],
      }));
      setCommentsList((prev) =>
        prev.map((c) =>
          c.id === parentId ? { ...c, replyCount: c.replyCount + 1 } : c,
        ),
      );
    } else {
      setCommentsList((prev) => [...prev, optimistic]);
    }

    setReplyingTo(null);

    try {
      // The server files a reply-to-a-reply under its thread itself; what it
      // needs from us is who was answered.
      const real = await createComment(post.id, text, replyTarget?.id, images);
      if (parentId) {
        setNewRepliesMap((prev) => ({
          ...prev,
          [parentId]: (prev[parentId] || []).map((r) =>
            r.id === optimisticId ? { ...(real as Comment), replyCount: 0 } : r,
          ),
        }));
      } else {
        setCommentsList((prev) =>
          prev.map((c) =>
            c.id === optimisticId ? { ...(real as Comment) } : c,
          ),
        );
      }
    } catch (error) {
      handleCommentDeleted(optimistic);
      setReplyingTo((current) => current ?? replyTarget);
      throw error;
    } finally {
      for (const url of localImageUrls) URL.revokeObjectURL(url);
    }
  };

  const handleCommentDeleted = (deleted: Comment) => {
    // Stop replying to something that is gone, or whose thread is.
    if (replyingTo?.id === deleted.id || replyingTo?.threadId === deleted.id) {
      setReplyingTo(null);
    }

    const parentId = deleted.parentId;
    if (parentId) {
      setNewRepliesMap((prev) =>
        prev[parentId]
          ? {
              ...prev,
              [parentId]: prev[parentId].filter((r) => r.id !== deleted.id),
            }
          : prev,
      );
      setCommentsList((prev) =>
        prev.map((c) =>
          c.id === parentId
            ? { ...c, replyCount: Math.max(0, c.replyCount - 1) }
            : c,
        ),
      );
      return;
    }

    // A top-level comment takes its replies with it.
    setCommentsList((prev) => prev.filter((c) => c.id !== deleted.id));
    setNewRepliesMap((prev) => {
      if (!prev[deleted.id]) return prev;
      const { [deleted.id]: _gone, ...rest } = prev;
      return rest;
    });
  };

  const handleReply = (commentId: string, threadId: string, userName: string) => {
    setReplyingTo({ id: commentId, threadId, userName });
    inputRef.current?.focus();
  };

  const composer = (
    <ReplyComposer
      textareaRef={inputRef}
      currentUserName={currentUserName}
      currentUserImage={currentUserImage}
      replyingTo={replyingTo}
      onCancelReply={() => setReplyingTo(null)}
      onSubmit={handleSubmitComment}
      placement={embedded?.composer ?? "page"}
    />
  );
  const Heading = embedded ? "h2" : "h1";

  const content = (
    <>
      {/* Header */}
      <div className="sticky top-0 z-10 flex items-center gap-4 border-b bg-background/80 px-4 py-3 backdrop-blur-sm">
        {embedded ? (
          <button
            type="button"
            onClick={embedded.onBack}
            aria-label="Back"
            className="rounded-full p-1.5 transition hover:bg-muted"
          >
            <ArrowLeft className="size-5" />
          </button>
        ) : (
          <Link
            href={`/groups/${groupId}`}
            className="rounded-full p-1.5 transition hover:bg-muted"
          >
            <ArrowLeft className="size-5" />
          </Link>
        )}
        <Heading className="text-lg font-bold">Post</Heading>
      </div>

      {/* Author */}
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <div className="flex items-center gap-3">
          {post.userImage ? (
            <img
              src={post.userImage}
              alt={post.userName || ""}
              className="h-12 w-12 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground">
              {(post.userName || post.userId).charAt(0).toUpperCase()}
            </div>
          )}
          <div className="flex flex-col">
            {post.userHandle ? (
              <a
                href={`/profile/${post.userHandle}`}
                className="text-[15px] font-bold leading-tight hover:underline"
              >
                {post.userName || post.userId}
              </a>
            ) : (
              <span className="text-[15px] font-bold leading-tight">
                {post.userName || post.userId}
              </span>
            )}
            {post.userHandle && (
              <span className="text-sm text-muted-foreground">
                @{post.userHandle}
              </span>
            )}
          </div>
        </div>
        <button className="rounded-full p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground">
          <MoreHorizontal className="size-5" />
        </button>
      </div>

      {/* Content */}
      {post.originalPostId ? (
        <>
          {post.content && (
            <div dir="auto" className={`px-4 pt-1 pb-2 text-[15px] leading-relaxed whitespace-pre-wrap${containsArabic(post.content) ? " font-arabic" : ""}`}>
              <MentionContent content={post.content} />
            </div>
          )}
          <div className="mx-4 mb-3 rounded-xl border p-3">
            {post.origContent !== null ? (
              <>
                <div className="mb-2 flex items-center gap-2">
                  {post.origUserImage ? (
                    <img
                      src={post.origUserImage}
                      alt=""
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-5 w-5 items-center justify-center rounded-full bg-muted text-[10px] text-muted-foreground">
                      {(post.origUserName || "").charAt(0).toUpperCase()}
                    </div>
                  )}
                  <span className="text-sm font-medium">
                    {post.origUserName}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    · {post.origCreatedAt ? timeAgo(new Date(post.origCreatedAt)) : ""}
                  </span>
                </div>
                {post.origContent && (
                  <p dir="auto" className={`text-sm leading-relaxed whitespace-pre-wrap${containsArabic(post.origContent) ? " font-arabic" : ""}`}>
                    <MentionContent content={post.origContent} />
                  </p>
                )}
                {post.origVideos && post.origVideos.length > 0 ? (
                  <div className="mt-2">
                    <PostVideo video={post.origVideos[0]} />
                  </div>
                ) : post.origImages && post.origImages.length > 0 ? (
                  <div className="mt-2">
                    <PostImages images={post.origImages} />
                  </div>
                ) : null}
              </>
            ) : (
              <p className="text-sm italic text-muted-foreground">
                This post has been deleted.
              </p>
            )}
          </div>
        </>
      ) : (
        post.content && (
          <div dir="auto" className={`px-4 pt-1 pb-3 text-[15px] md:text-base leading-relaxed whitespace-pre-wrap${containsArabic(post.content) ? " font-arabic" : ""}`}>
            <MentionContent content={post.content} />
          </div>
        )
      )}

      {post.videos.length > 0 ? (
        <div className="px-4 pb-1">
          <PostVideo video={post.videos[0]} />
        </div>
      ) : (
        <PostImages images={post.images} />
      )}

      {poll && (
        <PollBlock poll={poll} onVote={handleVote} className="px-4 pb-3 pt-1" />
      )}

      {post.linkPreview && (
        <LinkPreviewCard preview={post.linkPreview} className="mt-3" />
      )}

      {/* Timestamp, then views on the same line */}
      <div className="border-b px-4 pb-3 pt-2">
        <span className="text-sm text-muted-foreground">
          {formatFullDate(new Date(post.createdAt))}
        </span>
        {viewCount > 0 && (
          <span className="text-sm" title={viewsLabel(viewCount)}>
            <span className="text-muted-foreground"> · </span>
            <span className="font-bold tabular-nums">{formatCount(viewCount)}</span>{" "}
            <span className="text-muted-foreground">
              {viewCount === 1 ? "view" : "views"}
            </span>
          </span>
        )}
      </div>

      {/* Stats row */}
      {(likeCount > 0 || commentsList.length > 0 || likeRollingOut) && (
        <div className="flex items-center gap-4 border-b px-4 py-3">
          {commentsList.length > 0 && (
            <span className="text-sm">
              <span className="font-bold">{commentsList.length}</span>{" "}
              <span className="text-muted-foreground">
                {commentsList.length === 1 ? "reply" : "replies"}
              </span>
            </span>
          )}
          <AnimatedCount
            value={likeCount}
            rollKey={likeRollKey}
            onRollEnd={() => setLikeRollingOut(false)}
            className="text-sm"
            render={(count) => (
              <>
                <span className="font-bold">{count}</span>{" "}
                <span className="text-muted-foreground">
                  {count === 1 ? "like" : "likes"}
                </span>
              </>
            )}
          />
        </div>
      )}

      {/* Action bar */}
      <div className="flex items-center justify-around border-b px-4 py-2">
        <button
          className="rounded-full p-2 text-muted-foreground"
          onClick={() => inputRef.current?.focus()}
        >
          <MessageCircle className="size-5" />
        </button>
        <button className="rounded-full p-2 text-muted-foreground">
          <Repeat2 className="size-5" />
        </button>
        <LikeButton
          liked={liked}
          count={likeCount}
          onToggle={handleLike}
          showCount={false}
          iconClassName="size-5"
          className={`rounded-full p-2 ${liked ? "" : "text-muted-foreground"}`}
        />
        <button className="rounded-full p-2 text-muted-foreground">
          <Share className="size-5" />
        </button>
      </div>

      {embedded?.composer !== "docked" && composer}

      {/* Replies */}
      {commentsList.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No replies yet.
        </p>
      ) : (
        // Rows span the column and pad themselves, so their dividers and
        // highlights reach the edges.
        <div>
          <CommentList
            comments={commentsList}
            currentUserId={currentUserId}
            onReply={handleReply}
            onDeleted={handleCommentDeleted}
            newRepliesMap={newRepliesMap}
            highlightCommentId={highlightCommentId}
            highlightThreadId={highlightThreadId}
          />
        </div>
      )}
    </>
  );

  if (!embedded) {
    return (
      <main className="mx-auto max-w-2xl pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-20">
        {content}
      </main>
    );
  }

  // Fills what it is given: the post scrolls under its pinned header, and a
  // docked reply box stays below that, in view.
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-2xl pb-6">{content}</div>
      </div>
      {embedded.composer === "docked" && composer}
    </div>
  );
}
