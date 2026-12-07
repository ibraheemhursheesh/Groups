"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { NotificationItem } from "@groupss/shared/api-types";
import {
  acknowledgeNotification,
  getNotifications,
  markNotificationsRead,
} from "@/lib/api/browser";
import { useSession } from "@/app/lib/auth-client";
import { useRealtimeEvents } from "@/components/realtime-provider";

type Notifications = {
  items: NotificationItem[];
  /** Groups not yet seen: what the badge shows. */
  unreadCount: number;
  loaded: boolean;
  refresh: () => Promise<void>;
  /** Clears the badge. Every row keeps showing as new until it is clicked. */
  markSeen: () => void;
  /** The user clicked this notification, so it stops showing as new. */
  acknowledge: (notificationId: string) => void;
};

const NotificationsContext = createContext<Notifications | null>(null);

/**
 * Holds the signed-in user's notification feed for the whole app, once. The
 * badges in the side and bottom navs and the `/notifications` page all read
 * this one copy. So clearing the badge or acknowledging a row shows everywhere
 * at once, without waiting for the realtime channel to echo it back.
 *
 * Belongs in the root layout, inside {@link RealtimeProvider}, so it survives
 * navigation and hears `notifications-changed` from other tabs and actors.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { data: session } = useSession();
  const userId = session?.user?.id ?? null;

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  // Bumped by every read and every local change. A read only lands if nothing
  // happened after it set off, so a response that left before you opened the
  // list or clicked a row can't bring the badge or the "new" mark back.
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const started = ++generation.current;
    const feed = await getNotifications();
    if (started !== generation.current) return;
    setItems(feed.items);
    setUnreadCount(feed.unreadCount);
    setLoaded(true);
  }, []);

  useEffect(() => {
    // A switched or signed-out account must not keep the last one's feed, nor
    // receive a read that was in flight for it.
    generation.current++;
    setItems([]);
    setUnreadCount(0);
    setLoaded(false);
    if (userId) void refresh();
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

  const markSeen = useCallback(() => {
    if (unreadCount === 0) return;
    generation.current++;
    setUnreadCount(0);
    // Re-read afterwards rather than trusting the realtime echo, which may not
    // come. If the request fails the badge stays cleared until the next change.
    markNotificationsRead()
      .then(refresh)
      .catch(() => {});
  }, [unreadCount, refresh]);

  const acknowledge = useCallback(
    (notificationId: string) => {
      const item = items.find((i) => i.id === notificationId);
      if (!item || item.acknowledged) return;
      generation.current++;
      setItems((current) =>
        current.map((i) =>
          i.id === notificationId ? { ...i, acknowledged: true } : i,
        ),
      );
      acknowledgeNotification(notificationId)
        .then(refresh)
        .catch(() => {});
    },
    [items, refresh],
  );

  const value = useMemo(
    () => ({ items, unreadCount, loaded, refresh, markSeen, acknowledge }),
    [items, unreadCount, loaded, refresh, markSeen, acknowledge],
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}

/** The shared feed from {@link NotificationsProvider}. */
export function useNotifications(): Notifications {
  const context = useContext(NotificationsContext);
  if (!context) {
    throw new Error("useNotifications needs a <NotificationsProvider> above it");
  }
  return context;
}
