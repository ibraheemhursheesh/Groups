import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createViewCountBroadcaster } from "../src/realtime/view-counts";

const DELAY = 1000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("view count broadcaster", () => {
  it("sends a group's totals together once the delay is up", () => {
    const send = vi.fn();
    const announce = createViewCountBroadcaster(send, DELAY);

    announce([{ postId: "p1", groupId: "g1", viewCount: 3 }]);
    announce([
      { postId: "p1", groupId: "g1", viewCount: 4 },
      { postId: "p2", groupId: "g1", viewCount: 9 },
    ]);
    vi.advanceTimersByTime(DELAY - 1);
    expect(send).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("group:g1", {
      kind: "post-views",
      groupId: "g1",
      counts: { p1: 4, p2: 9 },
    });
  });

  it("keeps the larger total when requests report out of order", () => {
    const send = vi.fn();
    const announce = createViewCountBroadcaster(send, DELAY);

    announce([{ postId: "p1", groupId: "g1", viewCount: 7 }]);
    announce([{ postId: "p1", groupId: "g1", viewCount: 6 }]);
    vi.advanceTimersByTime(DELAY);

    expect(send.mock.calls[0][1].counts).toEqual({ p1: 7 });
  });

  it("sends each group only its own posts", () => {
    const send = vi.fn();
    const announce = createViewCountBroadcaster(send, DELAY);

    announce([
      { postId: "p1", groupId: "g1", viewCount: 1 },
      { postId: "p2", groupId: "g2", viewCount: 2 },
    ]);
    vi.advanceTimersByTime(DELAY);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith("group:g1", expect.objectContaining({ counts: { p1: 1 } }));
    expect(send).toHaveBeenCalledWith("group:g2", expect.objectContaining({ counts: { p2: 2 } }));
  });

  it("starts a fresh gathering after sending", () => {
    const send = vi.fn();
    const announce = createViewCountBroadcaster(send, DELAY);

    announce([{ postId: "p1", groupId: "g1", viewCount: 1 }]);
    vi.advanceTimersByTime(DELAY);
    announce([{ postId: "p2", groupId: "g1", viewCount: 5 }]);
    vi.advanceTimersByTime(DELAY);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1].counts).toEqual({ p2: 5 });
  });

  it("sends nothing when no view was new", () => {
    const send = vi.fn();
    const announce = createViewCountBroadcaster(send, DELAY);

    announce([]);
    vi.advanceTimersByTime(DELAY);

    expect(send).not.toHaveBeenCalled();
  });
});
