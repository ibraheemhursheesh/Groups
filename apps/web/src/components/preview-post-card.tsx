import { Play } from "lucide-react";
import type { PreviewPost } from "@groupss/shared/api-types";
import { cn, containsArabic, timeAgo } from "@/lib/utils";

/**
 * One post the admin picked for the group's preview, as a compact card: who
 * wrote it, the start of what they said, then its picture (if any).
 * Read-only — the people seeing it may not be able to open the post.
 */
export function PreviewPostCard({
  post,
  className,
  children,
}: {
  post: PreviewPost;
  className?: string;
  /** Laid over the card's top-right corner, e.g. a remove button. */
  children?: React.ReactNode;
}) {
  const hasMedia = post.thumbnail !== null || post.isVideo;
  const name = post.userName ?? "Someone";

  return (
    <article
      className={cn(
        "relative flex flex-col gap-3 overflow-hidden rounded-2xl border bg-card p-4 shadow-xs",
        className,
      )}
    >
      {/* Name over time, beside the avatar. Kept clear of whatever sits in
          the top-right corner. */}
      <header className={cn("flex items-center gap-2.5", children && "pr-8")}>
        {post.userImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={post.userImage}
            alt=""
            className="size-11 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground">
            {name.charAt(0).toUpperCase()}
          </span>
        )}
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold leading-5">
            {name}
          </span>
          <span className="text-xs leading-4 text-muted-foreground">
            {timeAgo(new Date(post.createdAt))}
          </span>
        </div>
      </header>

      {post.content && (
        <p
          dir="auto"
          className={cn(
            "whitespace-pre-line break-words text-[15px] leading-5",
            // Text alone gets the room a picture would have taken.
            hasMedia ? "line-clamp-3" : "line-clamp-[8]",
            containsArabic(post.content) && "font-arabic",
          )}
        >
          {post.content}
        </p>
      )}

      {/* Below the author and text, as in the feed. */}
      {hasMedia && (
        <div className="relative aspect-video shrink-0 overflow-hidden rounded-xl bg-muted">
          {post.thumbnail && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={post.thumbnail}
              alt=""
              className="size-full object-cover"
            />
          )}
          {post.isVideo && (
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex size-10 items-center justify-center rounded-full bg-black/60 text-white">
                <Play className="size-4 fill-current" />
              </span>
            </span>
          )}
        </div>
      )}

      {children && <div className="absolute right-3 top-3">{children}</div>}
    </article>
  );
}
