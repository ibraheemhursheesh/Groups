import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { member as memberTable } from "@groupss/db/schema";
import { groupTopic, userTopic, type RealtimeEvent } from "@groupss/shared/realtime";
import { db } from "../db";
import type { AppEnv } from "../http";
import { onMembershipChange, subscribe } from "./bus";

// Proxies and browsers will drop a silent stream; a comment line every 25s
// keeps it open without waking any application code.
const HEARTBEAT_MS = 25_000;

export const realtimeRoutes = new Hono<AppEnv>().get("/", async (c) => {
  const user = c.get("user");
  if (!user) {
    return c.text("Unauthorized", 401);
  }

  const userId = user.id;

  // Topics are derived server-side from membership rather than accepted from
  // the client, so a connection can only ever receive events for groups its
  // owner belongs to. Joining or leaving mid-session adjusts the set (see
  // `onMembershipChange` below); reading a public group you're not a member of
  // still doesn't push.
  const memberships = await db
    .select({ organizationId: memberTable.organizationId })
    .from(memberTable)
    .where(eq(memberTable.userId, userId));

  const encoder = new TextEncoder();
  const signal = c.req.raw.signal;

  // Held outside `start` so `cancel` can tear the subscription down too: a
  // client that goes away can surface as either an aborted request or a
  // cancelled stream, and leaking a listener plus an interval on the other path
  // would keep a dead connection alive for the life of the process.
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let unsubscribeUser: (() => void) | undefined;
      let unsubscribeMembership: (() => void) | undefined;
      const groupSubscriptions = new Map<string, () => void>();
      let heartbeat: ReturnType<typeof setInterval> | undefined;

      cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        unsubscribeUser?.();
        unsubscribeMembership?.();
        for (const unsubscribe of groupSubscriptions.values()) unsubscribe();
        groupSubscriptions.clear();
        try {
          controller.close();
        } catch {
          // Already closed by the runtime — nothing to do.
        }
      };

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // The client vanished between the abort event and this write.
          cleanup();
        }
      };

      // Flush headers immediately so the browser reports the connection open
      // rather than waiting for the first real event.
      write(": connected\n\n");

      const send = (event: RealtimeEvent) => {
        write(`data: ${JSON.stringify(event)}\n\n`);
      };

      const joinGroup = (groupId: string) => {
        if (closed || groupSubscriptions.has(groupId)) return;
        groupSubscriptions.set(groupId, subscribe(groupTopic(groupId), send));
      };

      const leaveGroup = (groupId: string) => {
        groupSubscriptions.get(groupId)?.();
        groupSubscriptions.delete(groupId);
      };

      unsubscribeUser = subscribe(userTopic(userId), send);
      for (const m of memberships) joinGroup(m.organizationId);
      unsubscribeMembership = onMembershipChange(userId, ({ groupId, joined }) =>
        joined ? joinGroup(groupId) : leaveGroup(groupId),
      );
      heartbeat = setInterval(() => write(": ping\n\n"), HEARTBEAT_MS);

      if (signal.aborted) cleanup();
      else signal.addEventListener("abort", () => cleanup());
    },

    cancel() {
      cleanup();
    },
  });

  // Built through the context rather than `new Response` so headers set by
  // earlier middleware (CORS) are kept.
  return c.body(stream, 200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    // Tells nginx-style proxies not to buffer the stream into uselessness.
    "X-Accel-Buffering": "no",
  });
});
