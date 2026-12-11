// Shared vocabulary for the realtime channel. Deliberately free of server
// imports so both the SSE route and the browser can use it.

export type RealtimeEvent =
  // Deliberately payload-free: the server only says "your notifications moved",
  // and the client re-reads them through an authenticated server action. That
  // keeps notification content off the push channel entirely.
  | { kind: "notifications-changed" }
  | {
      kind: "post-like";
      postId: string;
      groupId: string;
      // Authoritative total at commit time, not a delta — a client that missed
      // an event still lands on the right number from the next one.
      likeCount: number;
      actorId: string;
    }
  | {
      kind: "poll-vote";
      postId: string;
      groupId: string;
      // The whole tally, keyed by option id — authoritative at commit time,
      // for the same reason `likeCount` is. Which option the *viewer* picked
      // is deliberately absent: that is personal, and every client already
      // knows its own answer.
      counts: Record<string, number>;
      actorId: string;
    }
  | {
      kind: "post-views";
      groupId: string;
      // New view totals for the group's posts, keyed by post id: only posts
      // whose count moved, gathered for a moment so a busy group gets one
      // event rather than one per viewer. Views only ever go up, so a client
      // keeps the larger of what it has and what arrives, and an event that
      // turns up late can't wind a count back.
      counts: Record<string, number>;
    };

export const userTopic = (userId: string) => `user:${userId}`;
export const groupTopic = (groupId: string) => `group:${groupId}`;
