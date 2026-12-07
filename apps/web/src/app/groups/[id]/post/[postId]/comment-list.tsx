"use client";

import { useState, useRef, useEffect } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, MessageCircle, MoreHorizontal } from "lucide-react";
import { timeAgo, containsArabic } from "@/lib/utils";
import {
  deleteComment,
  getReplies,
  toggleLikeComment,
  updateComment,
} from "@/lib/api/browser";
import { MentionContent } from "@/components/mention-content";
import { LikeButton } from "@/components/like-button";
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
import { PostImages } from "../../post-images";

/*
 * Laid out like Bluesky's threaded view. Every row spans the column with 16px
 * of side padding; a 24px avatar shares a line with the name, and the text and
 * actions sit beside a 28px gutter under the avatar, so they line up with the
 * name. A reply's row starts 28px further in, right at its parent avatar's
 * center: the parent's 2px line runs down that x, and a rounded elbow turns
 * off it into each reply. Threads are separated by a divider.
 *
 * From a row's left edge: the avatar spans 16–40 (center 28), and the line
 * under it 27–29. A reply row is indented by pl-7 (28px), and its elbow sits at
 * -1px so the elbow's 2px left border lands on that same 27–29.
 */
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

/** Tints the full-width row of a highlighted comment, then fades it out. */
function highlightClass(flashing: boolean) {
  return `transition-colors duration-700 ${
    flashing ? "bg-muted" : "bg-transparent"
  }`;
}

/** The parent's line passing straight through a row to the rows below it. */
function ThreadLine() {
  return (
    <div
      aria-hidden
      className="absolute inset-y-0 left-[27px] w-0.5 bg-thread-line"
    />
  );
}

/**
 * The rounded turn off the parent's line into a reply row. It is 16px wide, so
 * it ends where the row's avatar starts; `heightClass` puts its bottom border
 * on the vertical center of what it points at.
 */
function Elbow({ heightClass }: { heightClass: string }) {
  return (
    <div
      aria-hidden
      className={`absolute top-0 -left-px w-4 rounded-bl-[8px] border-b-2 border-l-2 border-thread-line ${heightClass}`}
    />
  );
}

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

/** Not yet saved: the composer shows it before the server answers. */
const isOptimistic = (comment: Comment) => comment.id.startsWith("optimistic-");

/**
 * Starts a reply to `commentId`. Its author is who the reply answers (and who
 * is notified); `threadId` is the top-level comment it will appear under,
 * which is the comment itself unless it is a reply.
 */
type OnReply = (commentId: string, threadId: string, userName: string) => void;

function CommentAvatar({ comment }: { comment: Comment }) {
  // The name beside it says who this is, so the image needs no alt text.
  return comment.userImage ? (
    <img
      src={comment.userImage}
      alt=""
      className="size-6 shrink-0 rounded-full object-cover"
    />
  ) : (
    <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] text-muted-foreground">
      {(comment.userName || comment.userId).charAt(0).toUpperCase()}
    </div>
  );
}

/**
 * A comment's content, shared by top-level comments and replies: the header
 * (avatar, name, handle, time), then the text (or its editor) and the action
 * row beside the gutter under the avatar. The overflow menu gives the author
 * Edit and Delete; everyone gets Copy link, which points at this comment the
 * same way a notification does.
 */
function CommentBody({
  comment,
  currentUserId,
  threadId,
  onReply,
  onDeleted,
  hasRepliesBelow = false,
}: {
  comment: Comment;
  currentUserId: string;
  /** The top-level comment a reply from here appears under. */
  threadId: string;
  onReply: OnReply;
  onDeleted: (comment: Comment) => void;
  /** Run a line down the gutter to the reply rows that follow. */
  hasRepliesBelow?: boolean;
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
  const profileHref = comment.userHandle
    ? `/profile/${comment.userHandle}`
    : null;

  return (
    <>
      {/* Avatar, name, handle and time share one line; a long name or handle
          is cut short before the time is. */}
      <div className="flex h-6 items-center gap-1 text-[15px] leading-[17px]">
        {profileHref ? (
          // The name beside it is the same link, so this one stays out of the
          // tab order and away from screen readers.
          <a
            href={profileHref}
            aria-hidden
            tabIndex={-1}
            className="mr-0.5 shrink-0"
          >
            <CommentAvatar comment={comment} />
          </a>
        ) : (
          <span className="mr-0.5 shrink-0">
            <CommentAvatar comment={comment} />
          </span>
        )}
        <span className="min-w-0 truncate">
          {profileHref ? (
            <a href={profileHref} className="font-semibold hover:underline">
              {displayName}
            </a>
          ) : (
            <span className="font-semibold">{displayName}</span>
          )}
          {comment.userHandle && (
            <span className="text-muted-foreground">
              {" "}
              @{comment.userHandle}
            </span>
          )}
        </span>
        <span className="shrink-0 whitespace-nowrap text-muted-foreground">
          · {timeAgo(new Date(comment.createdAt))}
        </span>
      </div>

      <div className="flex">
        {/* The gutter under the avatar, carrying the line down to the
            replies; ml-[11px] centers the 2px line under the 24px avatar. */}
        <div className="flex w-7 shrink-0 flex-col pt-0.5">
          {hasRepliesBelow && (
            <div aria-hidden className="ml-[11px] w-0.5 flex-1 bg-thread-line" />
          )}
        </div>

        <div className="min-w-0 flex-1 pl-0.5">
          {editing ? (
            <div className="pb-1">
              <CommentEditor
                initial={content}
                allowEmpty={comment.images.length > 0}
                onCancel={() => setEditing(false)}
                onSave={async (text) => {
                  const result = await updateComment(comment.id, text);
                  setContent(result.content);
                  setEditing(false);
                }}
              />
            </div>
          ) : (
            <>
              {content && (
                <p
                  dir="auto"
                  className={`mb-0.5 text-[15px] leading-5 whitespace-pre-wrap break-words${containsArabic(content) ? " font-arabic" : ""}`}
                >
                  <MentionContent content={content} />
                </p>
              )}
              {comment.images.length > 0 && (
                <PostImages
                  images={comment.images}
                  className={`${content ? "mt-1.5" : "mt-0.5"} mb-1 justify-start rounded-xl`}
                />
              )}

              {/* Reply and like take equal slots on the left, the menu sits
                  alone on the right, as in the feed. The -ml lines the first
                  icon up with the text above, past the button's padding. */}
              <div className="-ml-1.5 flex items-center justify-between gap-3 pt-0.5 text-muted-foreground">
                <div className="flex max-w-80 flex-1 items-center">
                  <div className="flex-1">
                    <button
                      type="button"
                      onClick={() => onReply(comment.id, threadId, displayName)}
                      // A comment still being saved has no id the server
                      // knows, so it can't be answered yet.
                      disabled={isOptimistic(comment)}
                      aria-label={
                        comment.replyCount > 0
                          ? `Reply (${comment.replyCount} ${comment.replyCount === 1 ? "reply" : "replies"})`
                          : "Reply"
                      }
                      className="flex items-center gap-1 rounded-full p-[5px] text-[13px] leading-[17px] transition hover:text-foreground"
                    >
                      <MessageCircle className="size-[18px]" />
                      {comment.replyCount > 0 && (
                        <span className="tabular-nums">
                          {comment.replyCount}
                        </span>
                      )}
                    </button>
                  </div>
                  <div className="flex-1">
                    <LikeButton
                      liked={liked}
                      count={likeCount}
                      onToggle={handleLike}
                      iconClassName="size-[18px]"
                      className="rounded-full p-[5px] text-[13px] leading-[17px]"
                    />
                  </div>
                </div>
                {/* Nothing to link to, edit or delete until the server has it. */}
                {!isOptimistic(comment) && (
                  <PostActionMenu
                    postUrl={`${pathname}?${linkParams}`}
                    canEdit={isAuthor}
                    canDelete={isAuthor}
                    onEdit={() => setEditing(true)}
                    onDelete={() => setConfirmingDelete(true)}
                    trigger={
                      <button
                        type="button"
                        aria-label="More options"
                        className="rounded-full p-[5px] transition hover:text-foreground"
                      >
                        <MoreHorizontal className="size-[18px]" />
                      </button>
                    }
                  />
                )}
              </div>
            </>
          )}
        </div>
      </div>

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
    </>
  );
}

/**
 * Inline editor in place of the bubble. Enter saves and Shift+Enter breaks the
 * line, as in the composer; Escape backs out.
 */
function CommentEditor({
  initial,
  allowEmpty = false,
  onSave,
  onCancel,
}: {
  initial: string;
  /** The comment has images, so it can stand without text. */
  allowEmpty?: boolean;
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
  const canSave = !saving && (allowEmpty || trimmed.length > 0);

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
        className={`field-sizing-content min-h-10 w-full resize-none rounded-2xl border bg-transparent px-3 py-2 text-[15px] leading-5 outline-none transition focus:border-primary focus:ring-1 focus:ring-primary${containsArabic(text) ? " font-arabic" : ""}`}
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

/**
 * A reply, one step in from its parent. The parent's line runs on past it when
 * more replies follow, and an elbow off that line points at its avatar.
 */
function ReplyRow({
  comment,
  currentUserId,
  onReply,
  onDeleted,
  isLast,
  highlighted = false,
}: {
  comment: Comment;
  currentUserId: string;
  onReply: OnReply;
  onDeleted: (comment: Comment) => void;
  isLast: boolean;
  highlighted?: boolean;
}) {
  const { ref, flashing } = useArrivalHighlight(highlighted);

  return (
    <div ref={ref} className={`relative pl-7 ${highlightClass(flashing)}`}>
      {!isLast && <ThreadLine />}
      <div className="relative px-4 py-2">
        {/* 8px of padding plus half the 24px avatar puts its center at 20. */}
        <Elbow heightClass="h-[21px]" />
        <CommentBody
          comment={comment}
          currentUserId={currentUserId}
          threadId={comment.parentId || comment.id}
          onReply={onReply}
          onDeleted={onDeleted}
        />
      </div>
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
  onReply: OnReply;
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
  const hasToggle = comment.replyCount > 0;
  // Anything hanging off this comment: the toggle row and/or the replies.
  const hasRowsBelow = hasToggle || repliesVisible;

  return (
    <div>
      <div
        ref={ref}
        className={`px-4 pt-2.5 ${hasRowsBelow ? "" : "pb-2"} ${highlightClass(flashing)}`}
      >
        <CommentBody
          comment={comment}
          currentUserId={currentUserId}
          threadId={comment.id}
          onReply={onReply}
          onDeleted={onDeleted}
          hasRepliesBelow={hasRowsBelow}
        />
      </div>

      {/* Show / hide sits first in the thread, off the same line as the
          replies, so it stays put when they open below it. */}
      {hasToggle && (
        <div className={`relative pl-7 ${repliesVisible ? "" : "pb-2"}`}>
          {repliesVisible && <ThreadLine />}
          <div className="relative py-1 pl-5">
            {/* 4px of padding plus half the 20px line of text: center at 14. */}
            <Elbow heightClass="h-[15px]" />
            <button
              type="button"
              onClick={handleToggleReplies}
              disabled={loadingReplies}
              aria-expanded={showReplies}
              className="flex items-center gap-1 text-sm leading-5 text-muted-foreground transition hover:text-foreground hover:underline"
            >
              {loadingReplies
                ? "Loading..."
                : showReplies
                  ? "Hide replies"
                  : `Show ${comment.replyCount} ${comment.replyCount === 1 ? "reply" : "replies"}`}
              <ChevronDown
                className={`size-3.5 transition ${showReplies ? "rotate-180" : ""}`}
              />
            </button>
          </div>
        </div>
      )}

      {repliesVisible &&
        mergedReplies.map((reply, i) => (
          <ReplyRow
            key={reply.id}
            comment={reply}
            currentUserId={currentUserId}
            onReply={onReply}
            onDeleted={handleReplyDeleted}
            isLast={i === mergedReplies.length - 1}
            highlighted={reply.id === highlightCommentId}
          />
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
  onReply: OnReply;
  /** Called once the server has deleted a comment or reply. */
  onDeleted: (comment: Comment) => void;
  newRepliesMap?: Record<string, Comment[]>;
  highlightCommentId?: string | null;
  highlightThreadId?: string | null;
}) {
  return (
    <div className="divide-y">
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
