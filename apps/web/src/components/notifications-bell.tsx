"use client";

import Link from "next/link";
import { Bell, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import type { NotificationItem } from "@groupss/shared/api-types";
import { useSession } from "@/app/lib/auth-client";
import { useNotifications } from "@/app/lib/use-notifications";
import { timeAgo } from "@/lib/utils";
import { cn } from "@/lib/utils";

type NotificationsBellProps = {
  /**
   * Custom trigger, given the current unread count so it can show its own
   * badge. Defaults to the standalone outline bell button used in the header.
   */
  renderTrigger?: (unreadCount: number) => React.ReactNode;
  /** Which side the panel opens toward — "top" for the bottom nav. */
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  contentClassName?: string;
};

export function NotificationsBell({
  renderTrigger,
  side,
  align = "end",
  contentClassName = "w-80",
}: NotificationsBellProps = {}) {
  const { data: session } = useSession();
  const { items, unreadCount, loaded, markSeen, acknowledge } =
    useNotifications();

  if (!session?.user) return null;

  return (
    // Opening the panel clears the badge; each row stays new until clicked.
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) markSeen();
      }}
    >
      <DropdownMenuTrigger asChild>
        {renderTrigger ? (
          renderTrigger(unreadCount)
        ) : (
          <Button variant="outline" size="sm" className="relative gap-1.5">
            <Bell className="size-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-white">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </Button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent side={side} align={align} className={contentClassName}>
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          Notifications
        </p>

        {items.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            {loaded ? "Nothing yet." : "Loading…"}
          </p>
        ) : (
          items.map((item) => (
            <DropdownMenuItem key={item.id} asChild>
              <Link
                href={notificationHref(item)}
                onClick={() => acknowledge(item.id)}
                className={cn(
                  "flex cursor-pointer items-start gap-2 py-2",
                  !item.acknowledged && "bg-accent/50",
                )}
              >
                <ActorAvatar image={item.actorImages[0]} />
                <NotificationBody item={item} />
                {!item.acknowledged && <NewMark />}
              </Link>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Where a notification takes you. Comment notifications carry the comment to
 * scroll to and highlight (plus its thread, if it is a reply) as search params,
 * which the post page reads.
 */
export function notificationHref(item: NotificationItem): string {
  const path = `/groups/${item.groupId}/post/${item.postId}`;
  if (!item.commentId) return path;

  const params = new URLSearchParams({ comment: item.commentId });
  if (item.commentParentId) params.set("thread", item.commentParentId);
  return `${path}?${params}`;
}

/**
 * A row's text column: the sentence with the actors' names in bold, the quoted
 * post or comment it is about, and when it happened.
 */
export function NotificationBody({ item }: { item: NotificationItem }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      {/* One flowing sentence, Facebook-style: the preview (already cut short
          by the server) follows the statement on the same line. */}
      <span className="text-sm leading-snug">
        <ActorSentence text={item.text} names={item.actorNames ?? []} />
        {item.postPreview && <>: &quot;{item.postPreview}&quot;</>}
      </span>
      <span className="text-[11px] text-muted-foreground">
        {timeAgo(new Date(item.updatedAt))}
      </span>
    </span>
  );
}

/**
 * Bolds each actor name where it appears in the sentence, in order. A name
 * that can't be found is skipped, so the worst case is plain text.
 */
function ActorSentence({ text, names }: { text: string; names: string[] }) {
  const parts: React.ReactNode[] = [];
  let rest = text;
  names.forEach((name, index) => {
    const at = name ? rest.indexOf(name) : -1;
    if (at < 0) return;
    if (at > 0) parts.push(rest.slice(0, at));
    parts.push(
      <strong key={index} className="font-semibold">
        {name}
      </strong>,
    );
    rest = rest.slice(at + name.length);
  });
  parts.push(rest);
  return <>{parts}</>;
}

/**
 * The dot at the end of a notification that hasn't been clicked yet. The row's
 * tint says the same thing; the dot keeps it readable while hovering, which
 * tints every row, and says "New" to screen readers.
 */
export function NewMark() {
  return (
    <span className="ml-auto mt-1.5 size-2 shrink-0 rounded-full bg-primary">
      <span className="sr-only">New</span>
    </span>
  );
}

/**
 * The most recent actor's avatar. Like Facebook, a group of several people
 * still shows just one face; the sentence names the rest.
 */
export function ActorAvatar({ image }: { image: string | null | undefined }) {
  return (
    <span className="shrink-0 pt-0.5">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt=""
          className="size-12 rounded-full border border-background object-cover"
        />
      ) : (
        <span className="flex size-12 items-center justify-center rounded-full border border-background bg-muted text-muted-foreground">
          <User className="size-6" />
        </span>
      )}
    </span>
  );
}
