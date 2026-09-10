"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useSession } from "@/app/lib/auth-client";
import { useNotifications } from "@/app/lib/use-notifications";
import { markNotificationsRead } from "@/app/actions/notifications";
import { ActorAvatars } from "@/components/notifications-bell";
import { timeAgo, cn } from "@/lib/utils";

/**
 * Full-page notifications feed. It's what the mobile bottom nav links to; on
 * desktop the header bell still shows the popup, so nothing links here yet.
 * Opening the page marks everything read (like opening the popup does),
 * freezing the currently-unread rows so they stay highlighted while viewing.
 */
export default function NotificationsPage() {
  const { data: session, isPending } = useSession();
  const signedIn = !!session?.user;

  const { items, loaded, refresh } = useNotifications();
  const [highlighted, setHighlighted] = useState<Set<string>>(new Set());
  const markedRef = useRef(false);

  useEffect(() => {
    if (!loaded || markedRef.current) return;
    markedRef.current = true;
    setHighlighted(new Set(items.filter((item) => !item.read).map((i) => i.id)));
    void markNotificationsRead().then(refresh);
  }, [loaded, items, refresh]);

  return (
    <main className="mx-auto max-w-xl px-4 pb-12 pt-6">
      <div className="mb-4 flex items-center gap-2">
        <Link
          href="/"
          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
          aria-label="Home"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="text-lg font-semibold tracking-tight">Notifications</h1>
      </div>

      {!isPending && !signedIn ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          <Link href="/" className="text-primary hover:underline">
            Sign in
          </Link>{" "}
          to see your notifications.
        </p>
      ) : !loaded ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          Loading…
        </p>
      ) : items.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          Nothing yet.
        </p>
      ) : (
        <ul className="flex flex-col">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={`/groups/${item.groupId}/post/${item.postId}`}
                className={cn(
                  "flex items-start gap-3 rounded-lg px-2 py-3 transition hover:bg-accent/50",
                  (!item.read || highlighted.has(item.id)) && "bg-accent/50",
                )}
              >
                <ActorAvatars
                  images={item.actorImages}
                  total={item.actorCount}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm leading-snug">{item.text}</span>
                  {item.postPreview && (
                    <span className="truncate text-xs text-muted-foreground">
                      {item.postPreview}
                    </span>
                  )}
                  <span className="text-[11px] text-muted-foreground">
                    {timeAgo(new Date(item.updatedAt))}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
