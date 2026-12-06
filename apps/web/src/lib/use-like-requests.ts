"use client";

import { useCallback, useMemo, useRef } from "react";
import type { LikeResult } from "@groupss/shared/api-types";
import { toggleLikePost } from "@/lib/api/browser";

type Queue = {
  /** Toggles clicked but not yet answered. */
  pending: number;
  /** The last request in line; the next one waits for it. */
  tail: Promise<void>;
  /** The newest successful answer from the server. */
  latest: LikeResult | null;
};

export type LikeToggleCallbacks = {
  /** This click's request failed: undo its optimistic change. */
  onFailed: () => void;
  /**
   * Every click on the post has been answered. `result` is the server's
   * final word on whether the viewer likes it and the total, so it replaces
   * the optimistic state. Not called if every request failed.
   */
  onSettled: (result: LikeResult) => void;
};

/**
 * Sends like toggles for each post one at a time, in click order.
 *
 * The page shows a click straight away, but the server broadcasts every like
 * to the whole group, the clicker included, and those broadcasts land late.
 * Applied as they arrive, quick clicks bounce: 2 → 3 → 2 → 3 (your first
 * click, coming back) → 2. So while `isPending(postId)` is true, the page
 * should ignore broadcasts for that post. When the last request settles,
 * `onSettled` brings the page in line with the server, including any likes
 * from other people that arrived in the meantime.
 *
 * One at a time keeps the answers in the order the server applied them, so
 * the last answer is the current state.
 */
export function useLikeRequests() {
  const queues = useRef(new Map<string, Queue>());

  const isPending = useCallback(
    (postId: string) => (queues.current.get(postId)?.pending ?? 0) > 0,
    [],
  );

  const toggle = useCallback((postId: string, { onFailed, onSettled }: LikeToggleCallbacks) => {
    let queue = queues.current.get(postId);
    if (!queue) {
      queue = { pending: 0, tail: Promise.resolve(), latest: null };
      queues.current.set(postId, queue);
    }
    const q = queue;
    q.pending += 1;
    q.tail = q.tail.then(async () => {
      try {
        q.latest = await toggleLikePost(postId);
      } catch {
        onFailed();
      }
      q.pending -= 1;
      if (q.pending === 0) {
        queues.current.delete(postId);
        if (q.latest) onSettled(q.latest);
      }
    });
  }, []);

  // Stable across renders, so callers can list it as a dependency.
  return useMemo(() => ({ toggle, isPending }), [toggle, isPending]);
}
