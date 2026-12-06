"use client";

import { useCallback, useState, useRef } from "react";
import { ArrowLeft, MessageCircle, Repeat2, Bookmark, Share, MoreHorizontal } from "lucide-react";
import { timeAgo, containsArabic } from "@/lib/utils";
import { PostImages } from "../../post-images";
import { PostVideo } from "../../post-video";
import type { PostVideo as PostVideoData } from "@groupss/shared/media";
import { votePoll } from "@/lib/api/browser";
import { useLikeRequests } from "@/lib/use-like-requests";
import { createComment } from "@/lib/api/browser";
import { CommentList } from "./comment-list";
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
  originalPostId: string | null;
  origContent: string | null;
  origImages: string[] | null;
  origVideos: PostVideoData[] | null;
  origUserName: string | null;
  origUserImage: string | null;
  origCreatedAt: Date | null;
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
  const [commentsList, setCommentsList] = useState(initialComments);
  const [newRepliesMap, setNewRepliesMap] = useState<Record<string, Comment[]>>({});
  const [commentText, setCommentText] = useState("");
  const [replyingTo, setReplyingTo] = useState<{ id: string; userName: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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

  const handleSubmitComment = () => {
    const text = commentText.trim();
    if (!text) return;

    const parentId = replyingTo?.id || undefined;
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

    setCommentText("");
    setReplyingTo(null);

    createComment(post.id, text, parentId).then((real) => {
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
    });
  };

  const handleCommentDeleted = (deleted: Comment) => {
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
    if (replyingTo?.id === deleted.id) setReplyingTo(null);
  };

  const handleReply = (commentId: string, userName: string) => {
    setReplyingTo({ id: commentId, userName });
    inputRef.current?.focus();
  };

  return (
    <main className="mx-auto max-w-2xl pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-20">
      {/* Header */}
      <div className="sticky top-0 z-10 flex items-center gap-4 border-b bg-background/80 px-4 py-3 backdrop-blur-sm">
        <Link
          href={`/groups/${groupId}`}
          className="rounded-full p-1.5 transition hover:bg-muted"
        >
          <ArrowLeft className="size-5" />
        </Link>
        <h1 className="text-lg font-bold">Post</h1>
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

      {/* Timestamp */}
      <div className="border-b px-4 pb-3 pt-2">
        <span className="text-sm text-muted-foreground">
          {formatFullDate(new Date(post.createdAt))}
        </span>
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

      {/* Reply input: pinned above the bottom nav on mobile (whose bar is
          3rem tall plus the safe area), back in flow under the post from md up. */}
      <div className="fixed inset-x-0 bottom-[calc(3rem+env(safe-area-inset-bottom))] z-40 flex items-start gap-3 border-t bg-background px-4 py-3 md:static md:z-auto md:border-t-0 md:border-b">
        {currentUserImage ? (
          <img
            src={currentUserImage}
            alt=""
            className="mt-1 h-8 w-8 shrink-0 rounded-full object-cover"
          />
        ) : (
          <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
            {(currentUserName || "U").charAt(0).toUpperCase()}
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {replyingTo && (
            <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
              <span>Replying to <span className="text-primary">@{replyingTo.userName}</span></span>
              <button
                onClick={() => setReplyingTo(null)}
                className="ml-1 font-medium hover:text-foreground"
              >
                ✕
              </button>
            </div>
          )}
          <input
            ref={inputRef}
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmitComment();
              }
            }}
            placeholder={
              replyingTo
                ? `Reply to ${replyingTo.userName}...`
                : "Write your reply"
            }
            className="h-10 w-full rounded-full border bg-transparent px-4 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </div>
      </div>

      {/* Replies */}
      {commentsList.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No replies yet.
        </p>
      ) : (
        <div className="px-4 pt-3">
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
    </main>
  );
}
