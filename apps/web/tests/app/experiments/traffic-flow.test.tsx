import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrafficFlowDiagram } from "@/app/experiments/traffic-flow/traffic-flow-diagram";
import { createScenes } from "@/app/experiments/traffic-flow/scenes";
import {
  EASES,
  Timeline,
  flatten,
  play,
  type Segment,
} from "@/app/experiments/traffic-flow/timeline";

/* Path lengths of the six connectors as Chrome measures them. jsdom has no
   SVG geometry, so getTotalLength is stubbed with these. */
const LINE_LENGTHS: Record<string, number> = {
  "get-blog>example-com": 72,
  "get-v1-users>example-com": 165.7041015625,
  "example-com>blog-internal": 207.70425415039062,
  "example-com>api-internal": 103.70426940917969,
  "blog-internal>blog-service": 75.70445251464844,
  "api-internal>api-service": 101.70446014404297,
};

let intersect: ((isIntersecting: boolean) => void) | undefined;

beforeEach(() => {
  Object.defineProperty(SVGElement.prototype, "getTotalLength", {
    configurable: true,
    value(this: SVGElement) {
      return LINE_LENGTHS[`${this.dataset.from}>${this.dataset.to}`] ?? 0;
    },
  });
  global.IntersectionObserver = class {
    constructor(private cb: IntersectionObserverCallback) {
      intersect = (isIntersecting) =>
        this.cb(
          [{ isIntersecting } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
    }
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  intersect = undefined;
});

function renderSvg() {
  const { container, unmount } = render(<TrafficFlowDiagram />);
  const svg = container.querySelector("svg");
  if (!svg) throw new Error("no svg");
  return { svg, unmount };
}

describe("traffic-flow diagram markup", () => {
  it("tags every animated element the scenes look up", () => {
    const { svg } = renderSvg();
    expect(svg.querySelectorAll('[data-name="line"]')).toHaveLength(6);
    expect(svg.querySelectorAll('g[data-type="circle"]')).toHaveLength(10);
    expect(
      svg.querySelectorAll('[data-name="traffic-policy"] > g[data-name]'),
    ).toHaveLength(9);
    // Building every scene throws if any selector comes up empty.
    expect(() => createScenes(svg).loop()).not.toThrow();
  });
});

describe("traffic-flow choreography matches the original", () => {
  /* Start times, in seconds, observed on the original figure by sampling it
     every frame from the moment it scrolled into view. */
  const OBSERVED = {
    exampleComRevealed: 0.4,
    lineToApiInternal: 2.099,
    apiInternalRevealed: 2.282,
    lineToApiService: 3.182,
    apiServiceRevealed: 3.365,
    firstReset: 4.865,
    getBlogRevealed: 5.364,
    lineToBlogInternal: 7.263,
    blogInternalRevealed: 7.746,
    lineToBlogService: 8.446,
    secondReset: 9.962,
    wafTurnsPink: 11.461,
    thirdReset: 12.761,
    rateLimitTurnsPink: 13.861,
    fourthReset: 15.16,
    loopLength: 15.66,
  };

  /* Samples landed on frames (~16ms apart), so allow two frames. */
  const FRAME_TOLERANCE = 0.034;

  function startsOf(segments: Segment[], match: (s: Segment) => boolean) {
    return segments.filter(match).map((s) => s.start);
  }

  it("places every step at the same moment", () => {
    const { svg } = renderSvg();
    const scenes = createScenes(svg);
    const loop = scenes.loop();
    const segments = flatten(loop);
    const el = (selector: string) => svg.querySelector(selector);

    const revealed = (name: string) =>
      startsOf(
        segments,
        (s) => s.target === el(`[data-name="${name}"]`) && s.tween.props.opacity === 1,
      );
    const drawn = (from: string, to: string) =>
      startsOf(
        segments,
        (s) =>
          s.target === el(`[data-name="line"][data-from="${from}"][data-to="${to}"]`) &&
          s.tween.props.strokeDashoffset === 0,
      );
    const pink = (row: string) =>
      startsOf(
        segments,
        (s) =>
          s.target === el(`[data-name="${row}"] [data-name="text"]`) &&
          s.tween.props.fill === "var(--diagram-pink)",
      );
    const resets = startsOf(
      segments,
      (s) => s.target === el('[data-name="get-blog"]') && s.tween.props.opacity === 0.3,
    );

    const actual = {
      exampleComRevealed: revealed("example-com")[0],
      lineToApiInternal: drawn("example-com", "api-internal")[0],
      apiInternalRevealed: revealed("api-internal")[0],
      lineToApiService: drawn("api-internal", "api-service")[0],
      apiServiceRevealed: revealed("api-service")[0],
      firstReset: resets[0],
      getBlogRevealed: revealed("get-blog")[0],
      lineToBlogInternal: drawn("example-com", "blog-internal")[0],
      blogInternalRevealed: revealed("blog-internal")[0],
      lineToBlogService: drawn("blog-internal", "blog-service")[0],
      secondReset: resets[1],
      wafTurnsPink: pink("waf")[0],
      thirdReset: resets[2],
      rateLimitTurnsPink: pink("rate-limit")[0],
      fourthReset: resets[3],
      loopLength: loop.duration(),
    };

    for (const [step, observed] of Object.entries(OBSERVED)) {
      const value = actual[step as keyof typeof actual];
      expect(value, step).toBeGreaterThanOrEqual(observed - FRAME_TOLERANCE);
      expect(value, step).toBeLessThanOrEqual(observed + FRAME_TOLERANCE);
    }
  });

  it("gives each request run its original length", () => {
    const { svg } = renderSvg();
    const scenes = createScenes(svg);
    expect(scenes.apiRequest().duration()).toBeCloseTo(4.8741, 4);
    expect(scenes.blogRequest().duration()).toBeCloseTo(4.5894, 4);
    expect(scenes.apiRequestBlockedByWaf().duration()).toBeCloseTo(2.3047, 4);
    expect(scenes.blogRequestRateLimited().duration()).toBeCloseTo(1.9, 4);
  });
});

/* Attached, so getComputedStyle sees the inline styles. */
function box(opacity?: string) {
  const el = document.createElement("div");
  if (opacity) el.style.opacity = opacity;
  document.body.append(el);
  return el;
}

describe("timeline positions", () => {

  it("resolves <, >, += and -= like GSAP", () => {
    const a = box();
    const tl = new Timeline()
      .to(a, { opacity: 1, duration: 1 }) // 0 → 1
      .to(a, { opacity: 0, duration: 1 }, "<0.2") // 0.2 → 1.2
      .to(a, { opacity: 1, duration: 1 }, ">-0.5") // 0.7 → 1.7
      .to(a, { opacity: 0, duration: 1 }, "-=0.7") // 1.0 → 2.0
      .to(a, { opacity: 1, duration: 1 }, "+=0.5"); // 2.5 → 3.5
    expect(flatten(tl).map((s) => s.start)).toEqual([0, 0.2, 0.7, 1, 2.5]);
    expect(tl.duration()).toBe(3.5);
  });

  it("offsets nested timelines and applies their defaults", () => {
    const a = box();
    const inner = new Timeline({ duration: 2 }).to(a, { opacity: 1 });
    const tl = new Timeline().wait(1).add(inner);
    const [wait, tween] = [tl.children[0], flatten(tl)[0]];
    expect(wait.start).toBe(0);
    expect(tween.start).toBe(1);
    expect(tween.end).toBe(3);
  });
});

describe("timeline playback", () => {
  function clock() {
    let t = 0;
    let pending: (() => void) | undefined;
    return {
      options: {
        now: () => t,
        requestFrame: (cb: () => void) => {
          pending = cb;
          return 1;
        },
        cancelFrame: () => {
          pending = undefined;
        },
      },
      /** Moves time to `seconds` and runs the frame that was asked for. */
      at(seconds: number) {
        t = seconds * 1000;
        const cb = pending;
        pending = undefined;
        cb?.();
      },
    };
  }

  it("eases from the value an element has when the tween starts", () => {
    const el = box("0.2");
    const c = clock();
    play(new Timeline().to(el, { opacity: 1, duration: 1, ease: "power1.out" }), c.options);

    c.at(0.5);
    expect(Number(el.style.opacity)).toBeCloseTo(0.2 + 0.8 * EASES["power1.out"](0.5), 4);
    c.at(2);
    expect(el.style.opacity).toBe("1");
  });

  it("plays a yoyo out and back, holding for the repeat delay", () => {
    const el = box("0.6");
    const c = clock();
    play(
      new Timeline().to(el, {
        opacity: 1,
        duration: 0.15,
        yoyo: true,
        repeat: 1,
        repeatDelay: 0.1,
        ease: "power1.inOut",
      }),
      c.options,
    );

    c.at(0.15);
    expect(Number(el.style.opacity)).toBeCloseTo(1, 4);
    c.at(0.2); // still holding
    expect(Number(el.style.opacity)).toBeCloseTo(1, 4);
    c.at(0.325); // halfway back
    expect(Number(el.style.opacity)).toBeCloseTo(0.8, 4);
    c.at(1);
    expect(el.style.opacity).toBe("0.6");
  });

  it("starts every loop from the original inline styles", () => {
    const el = box("0.3");
    const c = clock();
    play(new Timeline().to(el, { opacity: 1, duration: 1, ease: "linear" }), {
      ...c.options,
      repeat: Infinity,
    });

    c.at(0.9);
    expect(Number(el.style.opacity)).toBeCloseTo(0.93, 4);
    c.at(1.25); // a quarter into the second run, starting from 0.3 again
    expect(Number(el.style.opacity)).toBeCloseTo(0.475, 4);
  });

  it("puts everything back on revert", () => {
    const el = box("0.3");
    const c = clock();
    const player = play(new Timeline().set(el, { opacity: 1, color: "red" }), c.options);
    expect(el.style.opacity).toBe("1");
    player.revert();
    expect(el.style.opacity).toBe("0.3");
    expect(el.style.color).toBe("");
  });
});

describe("traffic-flow in view", () => {
  let restoreMatchMedia: () => void;

  beforeEach(() => {
    const original = window.matchMedia;
    /* No reduced-motion preference, so the full loop plays. */
    window.matchMedia = ((query: string) => ({
      ...original(query),
      matches: query === "(prefers-reduced-motion: no-preference)",
    })) as typeof window.matchMedia;
    restoreMatchMedia = () => {
      window.matchMedia = original;
    };
  });

  afterEach(() => restoreMatchMedia());

  it("starts drawing the first request when it scrolls into view, and resets when it leaves", () => {
    const { svg } = renderSvg();
    const line = svg.querySelector(
      '[data-name="line"][data-from="get-v1-users"][data-to="example-com"]',
    ) as SVGElement;
    expect(line.style.opacity).toBe("");

    act(() => intersect?.(true));
    expect(line.style.opacity).toBe("1");

    act(() => intersect?.(false));
    expect(line.style.opacity).toBe("");
  });
});
