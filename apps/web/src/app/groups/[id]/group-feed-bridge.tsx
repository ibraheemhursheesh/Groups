"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";
import type { PendingPost } from "@groupss/shared/api-types";

type Listener = (post: PendingPost) => void;

const BridgeContext = createContext<{
  listener: React.RefObject<Listener | null>;
} | null>(null);

/**
 * Connects the group menu (top of the page) to the feed (PostsWrapper, further
 * down). The two sit in different branches of the server-rendered page, so a
 * post approved from the menu reaches the feed through here and shows up in
 * it straight away, as it does when approved from the desktop tabs.
 */
export function GroupFeedBridge({ children }: { children: React.ReactNode }) {
  const listener = useRef<Listener | null>(null);
  const value = useMemo(() => ({ listener }), []);
  return (
    <BridgeContext.Provider value={value}>{children}</BridgeContext.Provider>
  );
}

/** The feed's side: called with each post approved elsewhere on the page. */
export function useOnPostApproved(onApproved: Listener) {
  const context = useContext(BridgeContext);
  const latest = useRef(onApproved);
  latest.current = onApproved;

  useEffect(() => {
    if (!context) return;
    const forward: Listener = (post) => latest.current(post);
    context.listener.current = forward;
    return () => {
      if (context.listener.current === forward) context.listener.current = null;
    };
  }, [context]);
}

/** The menu's side: tells the feed a post was just approved. */
export function useAnnouncePostApproved() {
  const context = useContext(BridgeContext);
  return useCallback(
    (post: PendingPost) => context?.listener.current?.(post),
    [context],
  );
}
