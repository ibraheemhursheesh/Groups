"use client";

import { useState, useRef, useEffect } from "react";
import { ChevronDown } from "lucide-react";
import { timeAgo, containsArabic } from "@/lib/utils";
import { toggleLikeComment, getReplies } from "@/lib/api/browser";
import { MentionContent } from "@/components/mention-content";

const AVATAR_SIZE = "size-10";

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

function CommentItem({
  comment,
  currentUserId,
  onReply,
}: {
  comment: Comment;
  currentUserId: string;
  onReply: (commentId: string, userName: string) => void;
}) {
  const [liked, setLiked] = useState(comment.hasLiked);
  const [likeCount, setLikeCount] = useState(comment.likeCount);
  const likedRef = useRef(liked);
  likedRef.current = liked;
  const likeCountRef = useRef(likeCount);
  likeCountRef.current = likeCount;

  const handleLike = () => {
    const wasLiked = likedRef.current;
    setLiked(!wasLiked);
    setLikeCount(
      wasLiked ? likeCountRef.current - 1 : likeCountRef.current + 1,
    );
    toggleLikeComment(comment.id);
  };

  const parentId = comment.parentId || comment.id;

  return (
    <div className="flex gap-2.5">
      {comment.userImage ? (
        <img
          src={comment.userImage}
          alt={comment.userName || ""}
          className={`${AVATAR_SIZE} shrink-0 rounded-full object-cover`}
        />
      ) : (
        <div
          className={`flex ${AVATAR_SIZE} shrink-0 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground`}
        >
          {(comment.userName || comment.userId).charAt(0).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="rounded-2xl bg-muted/50 px-3 py-2">
          <div className="flex items-baseline gap-1.5">
            {comment.userHandle ? (
              <a
                href={`/profile/${comment.userHandle}`}
                className="text-xs font-medium hover:underline"
              >
                {comment.userName || comment.userId}
              </a>
            ) : (
              <span className="text-xs font-medium">
                {comment.userName || comment.userId}
              </span>
            )}
            {comment.userHandle && (
              <span className="text-[11px] text-muted-foreground">
                @{comment.userHandle}
              </span>
            )}
          </div>
          <p dir="auto" className={`text-sm whitespace-pre-wrap${containsArabic(comment.content) ? " font-arabic" : ""}`}><MentionContent content={comment.content} /></p>
        </div>
        <div className="mt-1 flex items-center gap-3 px-2 text-xs text-muted-foreground">
          <span>{timeAgo(new Date(comment.createdAt))}</span>
          <button
            onClick={handleLike}
            className={`font-medium transition hover:text-red-500 ${liked ? "text-red-500" : ""}`}
          >
            {liked ? "Liked" : "Like"}
            {likeCount > 0 ? ` (${likeCount})` : ""}
          </button>
          <button
            onClick={() =>
              onReply(parentId, comment.userName || comment.userId)
            }
            className="font-medium transition hover:text-foreground"
          >
            Reply
          </button>
        </div>
      </div>
    </div>
  );
}

function CommentWithReplies({
  comment,
  currentUserId,
  onReply,
  optimisticReplies = [],
}: {
  comment: Comment;
  currentUserId: string;
  onReply: (commentId: string, userName: string) => void;
  optimisticReplies?: Comment[];
}) {
  const [showReplies, setShowReplies] = useState(false);
  const [fetchedReplies, setFetchedReplies] = useState<Comment[]>([]);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);

  useEffect(() => {
    if (optimisticReplies.length > 0 && !showReplies) {
      setShowReplies(true);
    }
  }, [optimisticReplies.length]);

  const mergedReplies = (() => {
    const fetchedIds = new Set(fetchedReplies.map((r) => r.id));
    const extra = optimisticReplies.filter((r) => !fetchedIds.has(r.id));
    return [...fetchedReplies, ...extra];
  })();

  const handleToggleReplies = async () => {
    if (showReplies) {
      setShowReplies(false);
      return;
    }
    if (!hasFetched) {
      setLoadingReplies(true);
      try {
        const result = await getReplies(comment.id);
        setFetchedReplies(result as Comment[]);
        setHasFetched(true);
      } finally {
        setLoadingReplies(false);
      }
    }
    setShowReplies(true);
  };

  const [liked, setLiked] = useState(comment.hasLiked);
  const likedRef = useRef(liked);
  likedRef.current = liked;

  const [likeCount, setLikeCount] = useState(comment.likeCount);
  const likeCountRef = useRef(likeCount);
  likeCountRef.current = likeCount;

  const handleLike = () => {
    const wasLiked = likedRef.current;
    setLiked(!wasLiked);
    setLikeCount(
      wasLiked ? likeCountRef.current - 1 : likeCountRef.current + 1,
    );
    toggleLikeComment(comment.id);
  };

  const repliesVisible = showReplies && mergedReplies.length > 0;

  return (
    <div>
      <div className="flex gap-2.5">
        <div className="flex shrink-0 flex-col items-center">
          {comment.userImage ? (
            <img
              src={comment.userImage}
              alt={comment.userName || ""}
              className={`${AVATAR_SIZE} shrink-0 rounded-full object-cover`}
            />
          ) : (
            <div
              className={`flex ${AVATAR_SIZE} shrink-0 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground`}
            >
              {(comment.userName || comment.userId).charAt(0).toUpperCase()}
            </div>
          )}
          {repliesVisible && (
            <div className="mt-1 w-0.5 flex-1 bg-thread-line" />
          )}
        </div>
  
        <div className="min-w-0 flex-1">
          <div className="rounded-2xl bg-muted/50 px-3 py-2">
            <div className="flex items-baseline gap-1.5">
              {comment.userHandle ? (
                <a
                  href={`/profile/${comment.userHandle}`}
                  className="text-xs font-medium hover:underline"
                >
                  {comment.userName || comment.userId}
                </a>
              ) : (
                <span className="text-xs font-medium">
                  {comment.userName || comment.userId}
                </span>
              )}
              {comment.userHandle && (
                <span className="text-[11px] text-muted-foreground">
                  @{comment.userHandle}
                </span>
              )}
            </div>
            <p dir="auto" className={`text-sm whitespace-pre-wrap${containsArabic(comment.content) ? " font-arabic" : ""}`}><MentionContent content={comment.content} /></p>
          </div>
          <div className="mt-1 flex items-center gap-3 px-2 text-xs text-muted-foreground">
            <span>{timeAgo(new Date(comment.createdAt))}</span>
            <button
              onClick={handleLike}
              className={`font-medium transition hover:text-red-500 ${liked ? "text-red-500" : ""}`}
            >
              {liked ? "Liked" : "Like"}
              {likeCount > 0 ? ` (${likeCount})` : ""}
            </button>
            <button
              onClick={() =>
                onReply(comment.id, comment.userName || comment.userId)
              }
              className="font-medium transition hover:text-foreground"
            >
              Reply
            </button>
          </div>
  
          {comment.replyCount > 0 && (
            <button
              onClick={handleToggleReplies}
              disabled={loadingReplies}
              className="mt-1 flex items-center gap-1 px-2 text-xs font-medium text-primary transition hover:underline"
            >
              <ChevronDown
                className={`size-3 transition ${showReplies ? "rotate-180" : ""}`}
              />
              {loadingReplies
                ? "Loading..."
                : showReplies
                  ? "Hide replies"
                  : `Show ${comment.replyCount} ${comment.replyCount === 1 ? "reply" : "replies"}`}
            </button>
          )}
        </div>
      </div>
      {repliesVisible &&
        mergedReplies.map((reply, i) => (
          // Geometry: avatar is 40px with a 10px gap, so the line sits at
          // x=19–21 (avatar center) and replies start at x=50. With pt-3 the
          // reply avatar center is at y=32; the 33px elbow puts its 2px bottom
          // border at y=31–33.
          <div key={reply.id} className="relative pt-3 pl-[50px]">
            {i < mergedReplies.length - 1 && (
              <div className="absolute top-0 bottom-0 left-[19px] w-0.5 bg-thread-line" />
            )}
            <div className="absolute top-0 left-[19px] h-[33px] w-[31px] rounded-bl-[16px] border-b-2 border-l-2 border-thread-line" />
            <CommentItem
              comment={reply}
              currentUserId={currentUserId}
              onReply={onReply}
            />
          </div>
        ))}
    </div>
  );
}

export function CommentList({
  comments,
  currentUserId,
  onReply,
  newRepliesMap = {},
}: {
  comments: Comment[];
  currentUserId: string;
  onReply: (commentId: string, userName: string) => void;
  newRepliesMap?: Record<string, Comment[]>;
}) {
  return (
    <div className="space-y-4">
      {comments.map((comment) => (
        <CommentWithReplies
          key={comment.id}
          comment={comment}
          currentUserId={currentUserId}
          onReply={onReply}
          optimisticReplies={newRepliesMap[comment.id] || []}
        />
      ))}
    </div>
  );
}
