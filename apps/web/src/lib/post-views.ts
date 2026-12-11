"use client";

import { useCallback, useEffect, useRef } from "react";
import { VIEW_COOLDOWN_MS } from "@groupss/shared/views";
import { recordPostViews } from "@/lib/api/browser";

/** How long a post has to stay on screen to count as seen. */
export const VIEW_DWELL_MS = 500;

/** How long sightings wait to go out together in one request. */
export const VIEW_FLUSH_MS = 2000;

/** The most ids the API takes in one request. */
const MAX_BATCH = 100;

type SendViews = (
  postIds: string[],
  options: { keepalive: boolean },
) => Promise<void>;

/**
 * Collects the posts this page has shown and reports them in batches. A post
 * reported less than {@link VIEW_COOLDOWN_MS} ago isn't sent again: the server
 * wouldn't count it, so the repeat is kept off the wire.
 */
export function createViewRecorder(
  send: SendViews,
  flushDelay = VIEW_FLUSH_MS,
  cooldown = VIEW_COOLDOWN_MS,
) {
  // When each post was last reported, or put on its way. A failed request
  // takes its posts back out, so seeing one of them again tries again.
  const reportedAt = new Map<string, number>();
  const queued = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = (keepalive = false) => {
    if (timer) clearTimeout(timer);
    timer = null;
    while (queued.size > 0) {
      const batch = [...queued].slice(0, MAX_BATCH);
      for (const id of batch) queued.delete(id);
      send(batch, { keepalive }).catch(() => {
        for (const id of batch) reportedAt.delete(id);
      });
    }
  };

  return {
    /** Counts `postId` as seen by this viewer, if its cooldown is over. */
    mark(postId: string) {
      // A post still being created has no id the server knows.
      if (postId.startsWith("optimistic-")) return;
      const last = reportedAt.get(postId);
      if (last !== undefined && Date.now() - last < cooldown) return;
      reportedAt.set(postId, Date.now());
      queued.add(postId);
      timer ??= setTimeout(flush, flushDelay);
    },
    /** Sends everything waiting now, rather than when the delay runs out. */
    flush,
  };
}

const recorder = createViewRecorder((postIds, options) =>
  recordPostViews(postIds, options),
);

if (typeof window !== "undefined") {
  // The last couple of seconds' sightings would otherwise go with the page.
  // A tab being hidden is the last moment a phone reliably gives a page to run.
  const flushNow = () => recorder.flush(true);
  window.addEventListener("pagehide", flushNow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushNow();
  });
}

/** Counts `postId` as seen (past its cooldown). */
export const markPostViewed = (postId: string) => recorder.mark(postId);

/**
 * For a post's own page: opening it is seeing it, however briefly, and so is
 * coming back to its tab later — each counting past the cooldown.
 */
export function usePostPageView(postId: string) {
  useEffect(() => {
    markPostViewed(postId);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") markPostViewed(postId);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [postId]);
}

// Fine enough that a post several screens tall still gets a callback once it
// fills half the screen: its visible ratio never reaches 0.5 on its own.
const THRESHOLDS = Array.from({ length: 21 }, (_, i) => i / 20);

/**
 * Whether enough of a post is on screen to say it was seen: half of it, or,
 * for a post taller than two screens, half the screen's worth of it.
 */
export function isOnScreen(entry: IntersectionObserverEntry): boolean {
  if (!entry.isIntersecting) return false;
  const visible = entry.intersectionRect.height;
  const screen = entry.rootBounds?.height ?? window.innerHeight;
  const needed = Math.min(entry.boundingClientRect.height, screen) / 2;
  return visible > 0 && visible >= needed;
}

type ViewTracker = {
  observe(element: HTMLElement): (() => void) | undefined;
  disconnect(): void;
};

/**
 * Where a post that is on screen enough to count stands: the timer that will
 * count it, null while the tab is hidden (no one is looking), or "counted"
 * once this sighting has been counted.
 */
type Dwell = ReturnType<typeof setTimeout> | null | "counted";

const cancel = (dwell: Dwell | undefined) => {
  if (dwell !== undefined && dwell !== null && dwell !== "counted") {
    clearTimeout(dwell);
  }
};

function createViewTracker(onSeen: (postId: string) => void): ViewTracker | null {
  if (typeof IntersectionObserver === "undefined") return null;

  // A post counts once per sighting: staying on screen isn't seeing it again,
  // so a counted post waits for it to leave and come back — or for the tab
  // to — before it can count again (and then only past the cooldown, which
  // the recorder applies).
  const onScreen = new Map<Element, Dwell>();

  const startDwell = (element: Element) => {
    onScreen.set(
      element,
      document.visibilityState === "visible"
        ? setTimeout(() => seen(element), VIEW_DWELL_MS)
        : null,
    );
  };

  const stopDwell = (element: Element) => {
    cancel(onScreen.get(element));
    onScreen.delete(element);
  };

  const seen = (element: Element) => {
    onScreen.set(element, "counted");
    const postId = (element as HTMLElement).dataset.postId;
    if (postId) onSeen(postId);
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!isOnScreen(entry)) stopDwell(entry.target);
        else if (!onScreen.has(entry.target)) startDwell(entry.target);
      }
    },
    { threshold: THRESHOLDS },
  );

  // Hiding the tab pauses every post's dwell. Coming back starts it over for
  // every post on screen, counted or not: looking at the tab again is seeing
  // them again.
  const onVisibilityChange = () => {
    for (const [element, dwell] of onScreen) {
      cancel(dwell);
      startDwell(element);
    }
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  return {
    observe(element) {
      if (!element.dataset.postId) return;
      observer.observe(element);
      return () => {
        stopDwell(element);
        observer.unobserve(element);
      };
    },
    disconnect() {
      for (const dwell of onScreen.values()) cancel(dwell);
      onScreen.clear();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}

/**
 * A ref for a post's element (carrying the post's id as `data-post-id`) that
 * counts the post as seen each time it comes on screen and stays for
 * {@link VIEW_DWELL_MS} — past the cooldown, as the recorder decides. The ref
 * is stable, so re-rendering a row neither re-observes it nor restarts its
 * dwell.
 */
export function usePostViewRef() {
  const tracker = useRef<ViewTracker | null>(null);

  useEffect(
    () => () => {
      tracker.current?.disconnect();
      tracker.current = null;
    },
    [],
  );

  return useCallback((element: HTMLElement | null) => {
    if (!element) return;
    tracker.current ??= createViewTracker(markPostViewed);
    return tracker.current?.observe(element);
  }, []);
}
