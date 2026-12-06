"use client";

import { useState, useRef, useEffect } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { timeAgo, containsArabic } from "@/lib/utils";
import {
  deleteComment,
  getReplies,
  toggleLikeComment,
  updateComment,
} from "@/lib/api/browser";
import { MentionContent } from "@/components/mention-content";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PostActionMenu } from "../../post-action-menu";

const AVATAR_SIZE = "size-10";
const HIGHLIGHT_MS = 2000;

/**
 * For the comment a notification pointed at: scrolls it into view when it
 * mounts and reports `flashing` for {@link HIGHLIGHT_MS}. A reply only mounts
 * once its thread has been fetched and opened, so the scroll always lands on
 * something that is actually rendered.
 */
function useArrivalHighlight(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [flashing, setFlashing] = useState(active);

  useEffect(() => {
    if (!active) return;
    ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = setTimeout(() => setFlashing(false), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [active]);

  return { ref, flashing };
}

/**
 * The gray box behind a highlighted comment. The negative margin cancels the
 * padding, so the box bleeds past the comment without moving it (the reply
 * thread lines are positioned against this layout).
 */
function highlightClass(flashing: boolean) {
  return `-mx-2 -my-1 rounded-xl px-2 py-1 transition-colors duration-700 ${
    flashing ? "bg-muted" : "bg-transparent"
  }`;
}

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

/** Not yet saved: the composer shows it before the server answers. */
const isOptimistic = (comment: Comment) => comment.id.startsWith("optimistic-");

function CommentAvatar({ comment }: { comment: Comment }) {
  return comment.userImage ? (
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
  );
}

/**
 * Everything right of the avatar, shared by top-level comments and replies: the
 * bubble (or its editor), the Like / Reply row, and the overflow menu. The
 * author gets Edit and Delete there; everyone gets Copy link, which points at
 * this comment the same way a notification does.
 */
function CommentBody({
  comment,
  currentUserId,
  replyTargetId,
  onReply,
  onDeleted,
  children,
}: {
  comment: Comment;
  currentUserId: string;
  /** The top-level comment a reply from here attaches to. */
  replyTargetId: string;
  onReply: (commentId: string, userName: string) => void;
  onDeleted: (comment: Comment) => void;
  children?: React.ReactNode;
}) {
  const pathname = usePathname();
  const [liked, setLiked] = useState(comment.hasLiked);
  const [likeCount, setLikeCount] = useState(comment.likeCount);
  const likedRef = useRef(liked);
  likedRef.current = liked;
  const likeCountRef = useRef(likeCount);
  likeCountRef.current = likeCount;

  const [content, setContent] = useState(comment.content);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const isAuthor = comment.userId === currentUserId;
  const displayName = comment.userName || comment.userId;

  const handleLike = () => {
    const wasLiked = likedRef.current;
    setLiked(!wasLiked);
    setLikeCount(
      wasLiked ? likeCountRef.current - 1 : likeCountRef.current + 1,
    );
    toggleLikeComment(comment.id);
  };

  const linkParams = new URLSearchParams({ comment: comment.id });
  if (comment.parentId) linkParams.set("thread", comment.parentId);

  return (
    <div className="min-w-0 flex-1">
      {editing ? (
        <CommentEditor
          initial={content}
          onCancel={() => setEditing(false)}
          onSave={async (text) => {
            const result = await updateComment(comment.id, text);
            setContent(result.content);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <div className="rounded-2xl bg-muted/50 px-3 py-2">
            <div className="flex items-baseline gap-1.5">
              {comment.userHandle ? (
                <a
                  href={`/profile/${comment.userHandle}`}
                  className="text-xs font-medium hover:underline"
                >
                  {displayName}
                </a>
              ) : (
                <span className="text-xs font-medium">{displayName}</span>
              )}
              {comment.userHandle && (
                <span className="text-[11px] text-muted-foreground">
                  @{comment.userHandle}
                </span>
              )}
            </div>
            <p
              dir="auto"
              className={`text-sm whitespace-pre-wrap${containsArabic(content) ? " font-arabic" : ""}`}
            >
              <MentionContent content={content} />
            </p>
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
              onClick={() => onReply(replyTargetId, displayName)}
              className="font-medium transition hover:text-foreground"
            >
              Reply
            </button>
            {/* Nothing to link to, edit or delete until the server has it. */}
            {!isOptimistic(comment) && (
              // The menu's button is taller than this row's text; the negative
              // margin keeps it from growing the row.
              <span className="-my-1 flex">
                <PostActionMenu
                  postUrl={`${pathname}?${linkParams}`}
                  canEdit={isAuthor}
                  canDelete={isAuthor}
                  onEdit={() => setEditing(true)}
                  onDelete={() => setConfirmingDelete(true)}
                />
              </span>
            )}
          </div>
        </>
      )}

      {children}

      {isAuthor && (
        <DeleteCommentDialog
          open={confirmingDelete}
          onOpenChange={setConfirmingDelete}
          isReply={!!comment.parentId}
          replyCount={comment.replyCount}
          onConfirm={async () => {
            await deleteComment(comment.id);
            onDeleted(comment);
          }}
        />
      )}
    </div>
  );
}

/**
 * Inline editor in place of the bubble. Enter saves and Shift+Enter breaks the
 * line, as in the composer; Escape backs out.
 */
function CommentEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const trimmed = text.trim();
  const canSave = !saving && trimmed.length > 0;

  const save = async () => {
    if (!canSave) return;
    if (trimmed === initial) {
      onCancel();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(trimmed);
    } catch {
      setError("Couldn't save your changes. Try again.");
      setSaving(false);
    }
  };

  return (
    <div>
      <textarea
        ref={textareaRef}
        dir="auto"
        value={text}
        disabled={saving}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        rows={1}
        className={`field-sizing-content min-h-10 w-full resize-none rounded-2xl border bg-transparent px-3 py-2 text-sm outline-none transition focus:border-primary focus:ring-1 focus:ring-primary${containsArabic(text) ? " font-arabic" : ""}`}
      />
      <div className="mt-1 flex items-center gap-3 px-2 text-xs">
        <button
          onClick={onCancel}
          disabled={saving}
          className="font-medium text-muted-foreground transition hover:text-foreground"
        >
          Cancel
        </button>
        <button
          onClick={() => void save()}
          disabled={!canSave}
          className="font-medium text-primary transition hover:underline disabled:opacity-50 disabled:no-underline"
        >
          {saving ? "Saving..." : "Save"}
        </button>
        {error && <span className="text-destructive">{error}</span>}
      </div>
    </div>
  );
}

function DeleteCommentDialog({
  open,
  onOpenChange,
  isReply,
  replyCount,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isReply: boolean;
  replyCount: number;
  onConfirm: () => Promise<void>;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setDeleting(true);
    setError(null);
    try {
      // On success the comment leaves the list, and this dialog with it.
      await onConfirm();
    } catch {
      setError("Couldn't delete this comment. Try again.");
      setDeleting(false);
    }
  };

  const noun = isReply ? "reply" : "comment";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (deleting) return;
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Delete {noun}?</DialogTitle>
          <DialogDescription>
            {!isReply && replyCount > 0
              ? `This will also delete ${replyCount === 1 ? "its reply" : `its ${replyCount} replies`}. This can't be undone.`
              : "This can't be undone."}
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={deleting}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleConfirm}
            disabled={deleting}
          >
            {deleting ? "Deleting..." : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CommentItem({
  comment,
  currentUserId,
  onReply,
  onDeleted,
  highlighted = false,
}: {
  comment: Comment;
  currentUserId: string;
  onReply: (commentId: string, userName: string) => void;
  onDeleted: (comment: Comment) => void;
  highlighted?: boolean;
}) {
  const { ref, flashing } = useArrivalHighlight(highlighted);

  return (
    <div ref={ref} className={`flex gap-2.5 ${highlightClass(flashing)}`}>
      <CommentAvatar comment={comment} />
      <CommentBody
        comment={comment}
        currentUserId={currentUserId}
        replyTargetId={comment.parentId || comment.id}
        onReply={onReply}
        onDeleted={onDeleted}
      />
    </div>
  );
}

function CommentWithReplies({
  comment,
  currentUserId,
  onReply,
  onDeleted,
  optimisticReplies = [],
  highlightCommentId = null,
  openThread = false,
}: {
  comment: Comment;
  currentUserId: string;
  onReply: (commentId: string, userName: string) => void;
  onDeleted: (comment: Comment) => void;
  optimisticReplies?: Comment[];
  highlightCommentId?: string | null;
  /** Fetch and show the replies on mount: the highlighted comment is one. */
  openThread?: boolean;
}) {
  const [showReplies, setShowReplies] = useState(false);
  const [fetchedReplies, setFetchedReplies] = useState<Comment[]>([]);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);
  const { ref, flashing } = useArrivalHighlight(
    highlightCommentId === comment.id,
  );

  useEffect(() => {
    if (!openThread) return;
    let cancelled = false;
    setLoadingReplies(true);
    getReplies(comment.id)
      .then((result) => {
        if (cancelled) return;
        setFetchedReplies(result as Comment[]);
        setHasFetched(true);
        setShowReplies(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingReplies(false);
      });
    return () => {
      cancelled = true;
    };
  }, [openThread, comment.id]);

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

  // A reply can live in the fetched list here or, if it was just posted, in
  // the page's optimistic map; the page drops it from the latter.
  const handleReplyDeleted = (reply: Comment) => {
    setFetchedReplies((prev) => prev.filter((r) => r.id !== reply.id));
    onDeleted(reply);
  };

  const repliesVisible = showReplies && mergedReplies.length > 0;

  return (
    <div>
      <div ref={ref} className={`flex gap-2.5 ${highlightClass(flashing)}`}>
        <div className="flex shrink-0 flex-col items-center">
          <CommentAvatar comment={comment} />
          {repliesVisible && (
            <div className="mt-1 w-0.5 flex-1 bg-thread-line" />
          )}
        </div>

        <CommentBody
          comment={comment}
          currentUserId={currentUserId}
          replyTargetId={comment.id}
          onReply={onReply}
          onDeleted={onDeleted}
        >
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
        </CommentBody>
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
              onDeleted={handleReplyDeleted}
              highlighted={reply.id === highlightCommentId}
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
  onDeleted,
  newRepliesMap = {},
  highlightCommentId = null,
  highlightThreadId = null,
}: {
  comments: Comment[];
  currentUserId: string;
  onReply: (commentId: string, userName: string) => void;
  /** Called once the server has deleted a comment or reply. */
  onDeleted: (comment: Comment) => void;
  newRepliesMap?: Record<string, Comment[]>;
  highlightCommentId?: string | null;
  highlightThreadId?: string | null;
}) {
  return (
    <div className="space-y-4">
      {comments.map((comment) => (
        <CommentWithReplies
          key={comment.id}
          comment={comment}
          currentUserId={currentUserId}
          onReply={onReply}
          onDeleted={onDeleted}
          optimisticReplies={newRepliesMap[comment.id] || []}
          highlightCommentId={highlightCommentId}
          openThread={!!highlightCommentId && highlightThreadId === comment.id}
        />
      ))}
    </div>
  );
}
