import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { groupTopic, userTopic, type RealtimeEvent } from "@groupss/shared/realtime";
import { announceMembership, publish } from "../src/realtime/bus";
import { env } from "../src/env";

const mocks = vi.hoisted(() => ({
  session: { user: { id: "user-1" }, session: { id: "s-1" } } as {
    user: { id: string };
    session: { id: string };
  } | null,
  memberships: [{ organizationId: "group-1" }] as { organizationId: string }[],
}));

vi.mock("../src/auth", () => ({
  auth: {
    api: { getSession: async () => mocks.session },
    handler: async () => new Response(null, { status: 404 }),
  },
}));

/* Only the membership lookup touches the database, so a chain stub that ends
   in the rows is enough — the real schema and operators still run. */
vi.mock("../src/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async () => mocks.memberships,
      }),
    }),
  },
  pool: {},
}));

const { createApp } = await import("../src/app");
const app = createApp();

function open(headers: Record<string, string> = {}) {
  const controller = new AbortController();
  const response = app.request("/api/realtime", {
    signal: controller.signal,
    headers,
  });
  return { controller, response };
}

async function readerFor(response: Response) {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  return {
    next: async () => {
      const { value, done } = await reader.read();
      return done ? null : decoder.decode(value);
    },
    cancel: () => reader.cancel(),
  };
}

const like = (groupId: string, postId = "post-1"): RealtimeEvent => ({
  kind: "post-like",
  postId,
  groupId,
  likeCount: 5,
  actorId: "user-2",
});

const frame = (event: RealtimeEvent) => `data: ${JSON.stringify(event)}\n\n`;

beforeEach(() => {
  mocks.session = { user: { id: "user-1" }, session: { id: "s-1" } };
  mocks.memberships = [{ organizationId: "group-1" }];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/realtime", () => {
  it("refuses an unauthenticated connection", async () => {
    mocks.session = null;

    const response = await app.request("/api/realtime");

    expect(response.status).toBe(401);
    expect(response.headers.get("Content-Type")).not.toContain("event-stream");
  });

  it("answers with an unbuffered event stream", async () => {
    const { response, controller } = open();
    const res = await response;

    expect(res.headers.get("Content-Type")).toContain("text/event-stream");
    expect(res.headers.get("Cache-Control")).toContain("no-cache");
    expect(res.headers.get("X-Accel-Buffering")).toBe("no");

    controller.abort();
  });

  /* The browser opens this with `withCredentials` from the web app's origin,
     which it only allows when CORS names that origin and credentials. */
  it("lets the web app's origin read the stream with cookies", async () => {
    const origin = env.WEB_ORIGINS[0];
    const { response, controller } = open({ Origin: origin });
    const res = await response;

    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true");

    controller.abort();
  });

  it("opens with a comment so the browser sees the connection immediately", async () => {
    const { response, controller } = open();
    const reader = await readerFor(await response);

    expect(await reader.next()).toBe(": connected\n\n");

    controller.abort();
  });

  it("forwards an event published to the user's own topic", async () => {
    const { response, controller } = open();
    const reader = await readerFor(await response);
    await reader.next();

    const event: RealtimeEvent = { kind: "notifications-changed" };
    publish(userTopic("user-1"), event);

    expect(await reader.next()).toBe(frame(event));

    controller.abort();
  });

  it("forwards an event for a group the user belongs to", async () => {
    const { response, controller } = open();
    const reader = await readerFor(await response);
    await reader.next();

    publish(groupTopic("group-1"), like("group-1"));

    expect(await reader.next()).toBe(frame(like("group-1")));

    controller.abort();
  });

  /* Topics come from membership, never from the client, so a group the user is
     not in must not reach this connection. */
  it("stays silent for a group the user does not belong to", async () => {
    const { response, controller } = open();
    const reader = await readerFor(await response);
    await reader.next();

    publish(groupTopic("group-someone-else"), like("group-someone-else", "post-9"));
    // The next frame is the one from a topic that *is* subscribed, proving
    // nothing was queued ahead of it.
    publish(userTopic("user-1"), { kind: "notifications-changed" });

    expect(await reader.next()).toBe(frame({ kind: "notifications-changed" }));

    controller.abort();
  });

  it("starts delivering a group's events once the user joins it", async () => {
    const { response, controller } = open();
    const reader = await readerFor(await response);
    await reader.next();

    announceMembership("user-1", { groupId: "group-2", joined: true });
    publish(groupTopic("group-2"), like("group-2"));

    expect(await reader.next()).toBe(frame(like("group-2")));

    controller.abort();
  });

  it("stops delivering a group's events once the user leaves it", async () => {
    const { response, controller } = open();
    const reader = await readerFor(await response);
    await reader.next();

    announceMembership("user-1", { groupId: "group-1", joined: false });
    publish(groupTopic("group-1"), like("group-1"));
    publish(userTopic("user-1"), { kind: "notifications-changed" });

    expect(await reader.next()).toBe(frame({ kind: "notifications-changed" }));

    controller.abort();
  });

  it("ignores membership changes for other users", async () => {
    const { response, controller } = open();
    const reader = await readerFor(await response);
    await reader.next();

    announceMembership("user-2", { groupId: "group-2", joined: true });
    publish(groupTopic("group-2"), like("group-2"));
    publish(userTopic("user-1"), { kind: "notifications-changed" });

    expect(await reader.next()).toBe(frame({ kind: "notifications-changed" }));

    controller.abort();
  });

  it("stops delivering once the client disconnects", async () => {
    const { response, controller } = open();
    const reader = await readerFor(await response);
    await reader.next();

    controller.abort();
    // The subscription is gone, so this has nowhere to land and the stream ends.
    publish(userTopic("user-1"), { kind: "notifications-changed" });

    expect(await reader.next()).toBeNull();
  });

  it("subscribes to nothing but the user's own topic when they have no groups", async () => {
    mocks.memberships = [];

    const { response, controller } = open();
    const reader = await readerFor(await response);
    await reader.next();

    publish(groupTopic("group-1"), like("group-1"));
    publish(userTopic("user-1"), { kind: "notifications-changed" });

    expect(await reader.next()).toBe(frame({ kind: "notifications-changed" }));

    controller.abort();
  });
});
