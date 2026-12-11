import { groupTopic, type RealtimeEvent } from "@groupss/shared/realtime";
import { publish } from "./bus";

/** How long a group's new view totals gather before going out together. */
export const VIEW_BROADCAST_MS = 1000;

export type ViewTotal = { postId: string; groupId: string; viewCount: number };

/**
 * Gathers new view totals per group and publishes each group's as one event,
 * at most once per `delayMs`. A like reaches every member as its own event;
 * views can't: a hundred members scrolling past a new post would send each of
 * them a hundred events. Gathered, they get one.
 */
export function createViewCountBroadcaster(
  send: (topic: string, event: RealtimeEvent) => void,
  delayMs = VIEW_BROADCAST_MS,
) {
  const waiting = new Map<string, Map<string, number>>();

  return (totals: ViewTotal[]) => {
    for (const { postId, groupId, viewCount } of totals) {
      let counts = waiting.get(groupId);
      if (!counts) {
        const gathered = new Map<string, number>();
        waiting.set(groupId, gathered);
        setTimeout(() => {
          waiting.delete(groupId);
          send(groupTopic(groupId), {
            kind: "post-views",
            groupId,
            counts: Object.fromEntries(gathered),
          });
        }, delayMs);
        counts = gathered;
      }
      // Overlapping requests can report their totals out of order; the count
      // only rises, so the larger one is the newer.
      counts.set(postId, Math.max(counts.get(postId) ?? 0, viewCount));
    }
  };
}

/** Tells each group's members the new totals of the posts just viewed. */
export const announceViewCounts = createViewCountBroadcaster(publish);
