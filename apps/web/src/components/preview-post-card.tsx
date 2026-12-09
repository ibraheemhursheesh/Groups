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

  return (
    <article
      className={cn(
        "relative flex flex-col overflow-hidden rounded-xl border bg-card",
        className,
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-1.5 p-3">
        {/* Kept clear of whatever sits in the top-right corner. */}
        <div className={cn("flex items-center gap-2 text-sm", children && "pr-8")}>
          {post.userImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={post.userImage}
              alt=""
              className="size-5 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] text-muted-foreground">
              {(post.userName ?? "?").charAt(0).toUpperCase()}
            </span>
          )}
          <span className="min-w-0 truncate font-medium">
            {post.userName ?? "Someone"}
          </span>
          <span className="shrink-0 text-muted-foreground">
            · {timeAgo(new Date(post.createdAt))}
          </span>
        </div>
        {post.content && (
          <p
            dir="auto"
            className={cn(
              "whitespace-pre-line break-words text-sm",
              // Text alone gets the room a picture would have taken.
              hasMedia ? "line-clamp-3" : "line-clamp-[9]",
              containsArabic(post.content) && "font-arabic",
            )}
          >
            {post.content}
          </p>
        )}
        {/* Below the author and text, as in the feed. */}
        {hasMedia && (
          <div className="relative mt-1 aspect-video shrink-0 overflow-hidden rounded-lg bg-muted">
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
                <span className="flex size-9 items-center justify-center rounded-full bg-black/60 text-white">
                  <Play className="size-4 fill-current" />
                </span>
              </span>
            )}
          </div>
        )}
      </div>

      {children && <div className="absolute right-2 top-2">{children}</div>}
    </article>
  );
}
