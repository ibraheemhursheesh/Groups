"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useSession } from "@/app/lib/auth-client";
import { useNotifications } from "@/app/lib/use-notifications";
import {
  ActorAvatars,
  NewMark,
  notificationHref,
} from "@/components/notifications-bell";
import { timeAgo, cn } from "@/lib/utils";

/**
 * Full-page notifications feed, which the bell in the bottom and side navs
 * links to. Being here counts as seeing everything, so the badge clears on
 * arrival, and anything that lands while the page is open is seen as it
 * arrives. Each row still shows as new until it is clicked.
 */
export default function NotificationsPage() {
  const { data: session, isPending } = useSession();
  const signedIn = !!session?.user;

  const { items, unreadCount, loaded, markSeen, acknowledge } =
    useNotifications();

  useEffect(() => {
    if (unreadCount > 0) markSeen();
  }, [unreadCount, markSeen]);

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
                href={notificationHref(item)}
                onClick={() => acknowledge(item.id)}
                className={cn(
                  "flex items-start gap-3 rounded-lg px-2 py-3 transition hover:bg-accent/50",
                  !item.acknowledged && "bg-accent/50",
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
                {!item.acknowledged && <NewMark />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
