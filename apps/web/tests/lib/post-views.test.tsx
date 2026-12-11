import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VIEW_COOLDOWN_MS } from "@groupss/shared/views";
import {
  createViewRecorder,
  isOnScreen,
  usePostPageView,
  usePostViewRef,
  VIEW_DWELL_MS,
  VIEW_FLUSH_MS,
} from "@/lib/post-views";

const mocks = vi.hoisted(() => ({ recordPostViews: vi.fn() }));

vi.mock("@/lib/api/browser", () => ({
  recordPostViews: mocks.recordPostViews,
}));

/* Reports only what a test tells it to, through `show`. */
class FakeIntersectionObserver {
  static latest: FakeIntersectionObserver | null = null;
  readonly observed = new Set<Element>();
  constructor(readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.latest = this;
  }
  observe(element: Element) {
    this.observed.add(element);
  }
  unobserve(element: Element) {
    this.observed.delete(element);
  }
  disconnect() {
    this.observed.clear();
  }
  takeRecords() {
    return [];
  }
}

const SCREEN = 800;

function entry(
  target: Element,
  { visible, height = 100 }: { visible: number; height?: number },
): IntersectionObserverEntry {
  return {
    target,
    isIntersecting: visible > 0,
    intersectionRatio: visible / height,
    intersectionRect: { height: visible } as DOMRectReadOnly,
    boundingClientRect: { height } as DOMRectReadOnly,
    rootBounds: { height: SCREEN } as DOMRectReadOnly,
    time: 0,
  };
}

/** Puts `postId`'s element `visible` pixels on screen. */
function show(postId: string, visible: number, height = 100) {
  const observer = FakeIntersectionObserver.latest!;
  const target = document.querySelector(`[data-post-id="${postId}"]`)!;
  act(() =>
    observer.callback(
      [entry(target, { visible, height })],
      observer as unknown as IntersectionObserver,
    ),
  );
}

let visibility: DocumentVisibilityState = "visible";
function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function Feed({ ids }: { ids: string[] }) {
  const ref = usePostViewRef();
  return (
    <>
      {ids.map((id) => (
        <div key={id} ref={ref} data-post-id={id}>
          {id}
        </div>
      ))}
    </>
  );
}

/** Lets the dwell run out and the batch go out. */
const settle = () =>
  act(() => vi.advanceTimersByTime(VIEW_DWELL_MS + VIEW_FLUSH_MS));

beforeEach(() => {
  vi.useFakeTimers();
  mocks.recordPostViews.mockReset().mockResolvedValue(undefined);
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("createViewRecorder", () => {
  const COOLDOWN = 60_000;

  it("sends the posts seen within the delay together, each once", () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const recorder = createViewRecorder(send, 1000, COOLDOWN);

    recorder.mark("a");
    recorder.mark("b");
    recorder.mark("a");
    expect(send).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(["a", "b"], { keepalive: false });
  });

  it("holds back a post seen again within the cooldown", () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const recorder = createViewRecorder(send, 1000, COOLDOWN);

    recorder.mark("a");
    vi.advanceTimersByTime(COOLDOWN - 1);
    recorder.mark("a");
    vi.advanceTimersByTime(1000);

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends a post seen again once the cooldown is over", () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const recorder = createViewRecorder(send, 1000, COOLDOWN);

    recorder.mark("a");
    vi.advanceTimersByTime(COOLDOWN);
    recorder.mark("a");
    vi.advanceTimersByTime(1000);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(["a"], { keepalive: false });
  });

  it("leaves out a post the server doesn't have yet", () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const recorder = createViewRecorder(send, 1000);

    recorder.mark("optimistic-1234");
    vi.advanceTimersByTime(1000);

    expect(send).not.toHaveBeenCalled();
  });

  it("sends at once, outliving the page, when flushed", () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const recorder = createViewRecorder(send, 1000);

    recorder.mark("a");
    recorder.flush(true);

    expect(send).toHaveBeenCalledWith(["a"], { keepalive: true });
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("tries again, cooldown or not, the next time a post whose report failed is seen", async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error("offline"));
    const recorder = createViewRecorder(send, 1000, COOLDOWN);

    recorder.mark("a");
    await act(async () => vi.advanceTimersByTime(1000));

    send.mockResolvedValue(undefined);
    recorder.mark("a");
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(["a"], { keepalive: false });
  });

  it("splits more posts than one request takes", () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const recorder = createViewRecorder(send, 1000);

    for (let i = 0; i < 150; i++) recorder.mark(`p${i}`);
    vi.advanceTimersByTime(1000);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toHaveLength(100);
    expect(send.mock.calls[1][0]).toHaveLength(50);
  });
});

describe("isOnScreen", () => {
  const target = document.createElement("div");

  it("wants half of a short post", () => {
    expect(isOnScreen(entry(target, { visible: 49, height: 100 }))).toBe(false);
    expect(isOnScreen(entry(target, { visible: 50, height: 100 }))).toBe(true);
  });

  it("wants half the screen of a post too tall to ever be half visible", () => {
    expect(isOnScreen(entry(target, { visible: 399, height: 3000 }))).toBe(false);
    expect(isOnScreen(entry(target, { visible: 400, height: 3000 }))).toBe(true);
  });

  it("never counts a post that isn't on screen", () => {
    expect(isOnScreen(entry(target, { visible: 0, height: 0 }))).toBe(false);
  });
});

describe("usePostViewRef", () => {
  it("counts a post that stays on screen for the dwell", () => {
    render(<Feed ids={["dwell-a", "dwell-b"]} />);

    show("dwell-a", 80);
    act(() => vi.advanceTimersByTime(VIEW_DWELL_MS - 1));
    act(() => vi.advanceTimersByTime(VIEW_FLUSH_MS));
    expect(mocks.recordPostViews).not.toHaveBeenCalled();

    settle();
    expect(mocks.recordPostViews).toHaveBeenCalledWith(["dwell-a"], {
      keepalive: false,
    });
  });

  it("doesn't count a post scrolled past before the dwell", () => {
    render(<Feed ids={["flick-a"]} />);

    show("flick-a", 100);
    act(() => vi.advanceTimersByTime(VIEW_DWELL_MS / 2));
    show("flick-a", 0);
    settle();

    expect(mocks.recordPostViews).not.toHaveBeenCalled();
  });

  it("doesn't count a post that only peeks onto the screen", () => {
    render(<Feed ids={["peek-a"]} />);

    show("peek-a", 30);
    settle();

    expect(mocks.recordPostViews).not.toHaveBeenCalled();
  });

  it("pauses while the tab is hidden and starts over when it's back", () => {
    render(<Feed ids={["hidden-a"]} />);

    show("hidden-a", 100);
    act(() => vi.advanceTimersByTime(VIEW_DWELL_MS / 2));
    setVisibility("hidden");
    settle();
    expect(mocks.recordPostViews).not.toHaveBeenCalled();

    setVisibility("visible");
    act(() => vi.advanceTimersByTime(VIEW_DWELL_MS - 1));
    act(() => vi.advanceTimersByTime(VIEW_FLUSH_MS));
    expect(mocks.recordPostViews).not.toHaveBeenCalled();

    settle();
    expect(mocks.recordPostViews).toHaveBeenCalledWith(["hidden-a"], {
      keepalive: false,
    });
  });

  it("keeps a post's dwell going when the feed re-renders", () => {
    const { rerender } = render(<Feed ids={["rerender-a"]} />);

    show("rerender-a", 100);
    act(() => vi.advanceTimersByTime(VIEW_DWELL_MS / 2));
    rerender(<Feed ids={["rerender-a", "rerender-b"]} />);
    act(() => vi.advanceTimersByTime(VIEW_DWELL_MS / 2 + VIEW_FLUSH_MS));

    expect(mocks.recordPostViews).toHaveBeenCalledWith(["rerender-a"], {
      keepalive: false,
    });
  });

  it("doesn't count a post again just for staying on screen", () => {
    render(<Feed ids={["stay-a"]} />);

    show("stay-a", 100);
    settle();
    expect(mocks.recordPostViews).toHaveBeenCalledTimes(1);

    // Still on screen, scrolled a little, long past the cooldown.
    act(() => vi.advanceTimersByTime(VIEW_COOLDOWN_MS * 2));
    show("stay-a", 90);
    settle();

    expect(mocks.recordPostViews).toHaveBeenCalledTimes(1);
  });

  it("counts a post again when it comes back after the cooldown", () => {
    render(<Feed ids={["again-a"]} />);

    show("again-a", 100);
    settle();
    show("again-a", 0);
    act(() => vi.advanceTimersByTime(VIEW_COOLDOWN_MS));
    show("again-a", 100);
    settle();

    expect(mocks.recordPostViews).toHaveBeenCalledTimes(2);
    expect(mocks.recordPostViews).toHaveBeenLastCalledWith(["again-a"], {
      keepalive: false,
    });
  });

  it("doesn't count a post that comes back within the cooldown", () => {
    render(<Feed ids={["soon-a"]} />);

    show("soon-a", 100);
    settle();
    show("soon-a", 0);
    act(() => vi.advanceTimersByTime(VIEW_COOLDOWN_MS / 2));
    show("soon-a", 100);
    settle();

    expect(mocks.recordPostViews).toHaveBeenCalledTimes(1);
  });

  it("counts a post on screen again when the tab comes back after the cooldown", () => {
    render(<Feed ids={["tab-a"]} />);

    show("tab-a", 100);
    settle();
    setVisibility("hidden");
    act(() => vi.advanceTimersByTime(VIEW_COOLDOWN_MS));
    setVisibility("visible");
    settle();

    expect(mocks.recordPostViews).toHaveBeenCalledTimes(2);
  });
});

describe("usePostPageView", () => {
  function PostPage({ id }: { id: string }) {
    usePostPageView(id);
    return null;
  }

  it("counts the post when its page opens", () => {
    render(<PostPage id="page-a" />);
    act(() => vi.advanceTimersByTime(VIEW_FLUSH_MS));

    expect(mocks.recordPostViews).toHaveBeenCalledWith(["page-a"], {
      keepalive: false,
    });
  });

  it("counts it again when the tab comes back after the cooldown", () => {
    render(<PostPage id="page-b" />);
    act(() => vi.advanceTimersByTime(VIEW_FLUSH_MS));

    setVisibility("hidden");
    act(() => vi.advanceTimersByTime(VIEW_COOLDOWN_MS / 2));
    setVisibility("visible");
    act(() => vi.advanceTimersByTime(VIEW_FLUSH_MS));
    expect(mocks.recordPostViews).toHaveBeenCalledTimes(1);

    setVisibility("hidden");
    act(() => vi.advanceTimersByTime(VIEW_COOLDOWN_MS));
    setVisibility("visible");
    act(() => vi.advanceTimersByTime(VIEW_FLUSH_MS));
    expect(mocks.recordPostViews).toHaveBeenCalledTimes(2);
  });
});
