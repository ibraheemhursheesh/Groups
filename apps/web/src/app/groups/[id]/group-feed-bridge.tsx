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
import type { LinkPreview } from "@groupss/shared/links";

/**
 * Something done outside the feed, from the top of the page, that the feed
 * has to show. Any request it took has already been sent.
 */
export type FeedChange =
  /** A moderator decided on a pending post in a menu or dialog. */
  | { kind: "post"; post: PendingPost; action: "approve" | "reject" }
  /** A moderator decided on a join request in a menu or dialog. */
  | { kind: "join-request"; requestId: string }
  /** The admin took a post out of the group's preview in its settings. */
  | { kind: "preview-removed"; postId: string }
  /** Deleted from the search's results. */
  | { kind: "post-deleted"; postId: string }
  /** Edited from the search's results, as saved. */
  | {
      kind: "post-edited";
      postId: string;
      content: string;
      images: string[];
      linkPreview: LinkPreview | null;
    }
  /** Shared from the search's results: the form that was sent. */
  | { kind: "post-shared"; formData: FormData };

type Listener = (change: FeedChange) => void;

const BridgeContext = createContext<{
  listener: React.RefObject<Listener | null>;
} | null>(null);

/**
 * Connects what opens from the top of the page (the mobile menu, the desktop
 * settings dialog, the post search) to the feed further down (PostsWrapper).
 * They sit in different branches of the server-rendered page, so a change
 * made up there reaches the feed through here: an approved post shows up in
 * it straight away, the feed's own queue tabs drop what was handled, a post
 * taken out of the preview offers to go back in from its menu, and a post
 * deleted, edited or shared from the search results is so in the feed too.
 */
export function GroupFeedBridge({ children }: { children: React.ReactNode }) {
  const listener = useRef<Listener | null>(null);
  const value = useMemo(() => ({ listener }), []);
  return (
    <BridgeContext.Provider value={value}>{children}</BridgeContext.Provider>
  );
}

/** The feed's side: called with each change made elsewhere on the page. */
export function useOnFeedChange(onChange: Listener) {
  const context = useContext(BridgeContext);
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    if (!context) return;
    const forward: Listener = (change) => latest.current(change);
    context.listener.current = forward;
    return () => {
      if (context.listener.current === forward) context.listener.current = null;
    };
  }, [context]);
}

/** The other side: tells the feed what was just done. */
export function useAnnounceFeedChange() {
  const context = useContext(BridgeContext);
  return useCallback(
    (change: FeedChange) => context?.listener.current?.(change),
    [context],
  );
}
