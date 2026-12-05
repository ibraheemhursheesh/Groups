"use client";

import { useCallback, useEffect, useState } from "react";
import type { NotificationItem } from "@groupss/shared/api-types";
import { getNotifications } from "@/lib/api/browser";
import { useSession } from "@/app/lib/auth-client";
import { useRealtimeEvents } from "@/components/realtime-provider";

/**
 * Loads the signed-in user's notification feed and keeps it current via the
 * realtime channel. Read-only: callers that want to clear the badge call
 * {@link markNotificationsRead} themselves and then `refresh`.
 *
 * The desktop {@link NotificationsBell} keeps its own copy of this so its
 * dropdown-specific behaviour stays isolated; this hook backs the mobile
 * bottom-nav badge and the `/notifications` route.
 */
export function useNotifications() {
  const { data: session } = useSession();
  const userId = session?.user?.id ?? null;

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const feed = await getNotifications();
    setItems(feed.items);
    setUnreadCount(feed.unreadCount);
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!userId) return;
    void refresh();
  }, [userId, refresh]);

  useRealtimeEvents(
    useCallback(
      (event) => {
        if (event.kind !== "notifications-changed") return;
        void refresh();
      },
      [refresh],
    ),
  );

  return { items, unreadCount, loaded, refresh };
}
