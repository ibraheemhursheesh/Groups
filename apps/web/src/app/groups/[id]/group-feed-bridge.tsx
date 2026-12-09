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

/** Something a moderator decided outside the feed, in a menu or dialog. */
export type QueueDecision =
  | { kind: "post"; post: PendingPost; action: "approve" | "reject" }
  | { kind: "join-request"; requestId: string }
  /** The admin took a post out of the group's preview in its settings. */
  | { kind: "preview-removed"; postId: string };

type Listener = (decision: QueueDecision) => void;

const BridgeContext = createContext<{
  listener: React.RefObject<Listener | null>;
} | null>(null);

/**
 * Connects the moderation queues opened from the top of the page (the mobile
 * menu, the desktop settings dialog) to the feed further down (PostsWrapper).
 * They sit in different branches of the server-rendered page, so a decision
 * made up there reaches the feed through here: an approved post shows up in
 * it straight away, the feed's own queue tabs drop what was handled, and a
 * post taken out of the preview offers to go back in from its menu.
 */
export function GroupFeedBridge({ children }: { children: React.ReactNode }) {
  const listener = useRef<Listener | null>(null);
  const value = useMemo(() => ({ listener }), []);
  return (
    <BridgeContext.Provider value={value}>{children}</BridgeContext.Provider>
  );
}

/** The feed's side: called with each decision made elsewhere on the page. */
export function useOnQueueDecision(onDecision: Listener) {
  const context = useContext(BridgeContext);
  const latest = useRef(onDecision);
  latest.current = onDecision;

  useEffect(() => {
    if (!context) return;
    const forward: Listener = (decision) => latest.current(decision);
    context.listener.current = forward;
    return () => {
      if (context.listener.current === forward) context.listener.current = null;
    };
  }, [context]);
}

/** The queues' side: tells the feed what was just decided. */
export function useAnnounceQueueDecision() {
  const context = useContext(BridgeContext);
  return useCallback(
    (decision: QueueDecision) => context?.listener.current?.(decision),
    [context],
  );
}
