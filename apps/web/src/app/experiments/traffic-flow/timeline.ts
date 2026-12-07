/* A small GSAP-style timeline that writes inline styles.

   The replicated figure is driven by a timeline that works like GSAP's:
   tweens are placed with position parameters ("<", ">-0.5", "-=0.7", …),
   timelines nest, and each tween reads its starting value from the element at
   the moment it starts. This file reproduces those semantics so the scene code
   can be written the same way:

   - Timeline   builds the schedule (to / set / wait / add, plus positions).
   - play()     flattens it into start/end events and runs it on rAF,
                optionally looping. Every inline style it touches is recorded
                and put back on revert, and at each loop boundary, so every
                iteration starts from the markup's own attributes. */

export type EaseName =
  | "linear"
  | "power1.out"
  | "power1.inOut"
  | "power4.out"
  | "sine.out";

const easeInOut =
  (easeIn: (t: number) => number) =>
  (t: number): number =>
    t < 0.5 ? easeIn(t * 2) / 2 : 1 - easeIn((1 - t) * 2) / 2;

/* GSAP's curves: powerN is a polynomial of degree N + 1. */
export const EASES: Record<EaseName, (t: number) => number> = {
  linear: (t) => t,
  "power1.out": (t) => 1 - (1 - t) ** 2,
  "power1.inOut": easeInOut((t) => t ** 2),
  "power4.out": (t) => 1 - (1 - t) ** 5,
  "sine.out": (t) => Math.sin((t * Math.PI) / 2),
};

export type TweenOptions = {
  duration?: number;
  ease?: EaseName;
  repeat?: number;
  repeatDelay?: number;
  /** Play every odd repeat backwards. */
  yoyo?: boolean;
};

/** CSS properties in camelCase, e.g. `{ strokeDashoffset: 0, fill: "red" }`. */
export type StyleProps = Record<string, string | number>;

/** Tween options and the CSS properties to animate, in one object. */
export type TweenVars = TweenOptions & {
  [prop: string]: string | number | boolean | undefined;
};

/**
 * Where to place a child, GSAP-style:
 * - number: absolute time in seconds
 * - "<" / "<0.2": start of the previous child, plus an offset
 * - ">" / ">-0.5": end of the previous child, plus an offset
 * - "+=0.5" / "-=0.7": end of the whole timeline, plus an offset
 * - omitted: end of the whole timeline
 */
export type Position = number | string;

export type Targets =
  | Element
  | null
  | undefined
  | Iterable<Element | null | undefined>;

export type Tween = {
  targets: Element[];
  props: StyleProps;
  duration: number;
  ease: EaseName;
  repeat: number;
  repeatDelay: number;
  yoyo: boolean;
};

type Child = { start: number; node: Tween | Timeline };

/* Rounding keeps sums like 0.1 + 0.2 from drifting across hundreds of
   relative placements. */
const round = (n: number) => Math.round(n * 1e7) / 1e7 || 0;

function toArray(targets: Targets): Element[] {
  if (!targets) return [];
  if (targets instanceof Element) return [targets];
  return Array.from(targets).filter((t): t is Element => t instanceof Element);
}

export function tweenDuration(tween: Tween) {
  return (
    tween.duration * (tween.repeat + 1) + tween.repeatDelay * tween.repeat
  );
}

function childDuration(node: Tween | Timeline) {
  return node instanceof Timeline ? node.duration() : tweenDuration(node);
}

export class Timeline {
  readonly children: Child[] = [];
  private last: Child | undefined;

  constructor(private readonly defaults: TweenOptions = {}) {}

  duration(): number {
    let end = 0;
    for (const { start, node } of this.children) {
      end = Math.max(end, start + childDuration(node));
    }
    return round(end);
  }

  to(targets: Targets, vars: TweenVars, position?: Position): this {
    const {
      duration = 0.5,
      ease = "power1.out",
      repeat = 0,
      repeatDelay = 0,
      yoyo = false,
      ...rest
    } = { ...this.defaults, ...vars };
    const props: StyleProps = {};
    for (const [key, value] of Object.entries(rest)) {
      if (typeof value === "string" || typeof value === "number") props[key] = value;
    }
    return this.insert(
      {
        targets: toArray(targets),
        props,
        duration,
        ease,
        repeat,
        repeatDelay,
        yoyo,
      },
      position,
    );
  }

  /** A zero-length tween: applies the values the moment it is reached. */
  set(targets: Targets, props: StyleProps, position?: Position): this {
    return this.to(targets, { ...props, duration: 0 }, position);
  }

  /** Holds the timeline for `seconds` without animating anything. */
  wait(seconds: number, position?: Position): this {
    return this.to([], { duration: seconds }, position);
  }

  add(child: Timeline, position?: Position): this {
    return this.insert(child, position);
  }

  private resolve(position: Position | undefined): number {
    const end = this.duration();
    if (position === undefined) return end;
    if (typeof position === "number") return position;
    const prev = this.last ?? { start: 0, node: new Timeline() };
    const offset = (s: string) => Number.parseFloat(s) || 0;
    if (position.startsWith("<")) return prev.start + offset(position.slice(1));
    if (position.startsWith(">")) {
      return prev.start + childDuration(prev.node) + offset(position.slice(1));
    }
    if (position.startsWith("+=")) return end + offset(position.slice(2));
    if (position.startsWith("-=")) return end - offset(position.slice(2));
    return offset(position);
  }

  private insert(node: Tween | Timeline, position?: Position): this {
    let start = round(this.resolve(position));
    /* Placing something before zero pushes everything else later, so the
       timeline never starts with a gap at negative time. */
    if (start < 0) {
      for (const child of this.children) child.start = round(child.start - start);
      start = 0;
    }
    const child = { start, node };
    this.children.push(child);
    this.last = child;
    return this;
  }
}

/* ---------- flattening ---------- */

export type Segment = {
  start: number;
  end: number;
  tween: Tween;
  target: Element;
};

type TimelineEvent = { time: number; kind: "start" | "end"; segment: Segment };

/** Every tween/target pair with its absolute start and end time. */
export function flatten(timeline: Timeline, offset = 0): Segment[] {
  const out: Segment[] = [];
  for (const { start, node } of timeline.children) {
    const at = round(offset + start);
    if (node instanceof Timeline) {
      out.push(...flatten(node, at));
    } else {
      for (const target of node.targets) {
        out.push({ start: at, end: round(at + tweenDuration(node)), tween: node, target });
      }
    }
  }
  return out;
}

function buildEvents(timeline: Timeline): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  for (const segment of flatten(timeline)) {
    events.push({ time: segment.start, kind: "start", segment });
    events.push({ time: segment.end, kind: "end", segment });
  }
  /* Stable sort: ties keep build order, so a later tween wins over an earlier
     one that touches the same property at the same moment. */
  return events.sort((a, b) => a.time - b.time);
}

/* ---------- values ---------- */

const kebab = (prop: string) =>
  prop.startsWith("--") ? prop : prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

type Rgba = [number, number, number, number];

const NUMBER = /^(-?\d*\.?\d+(?:e-?\d+)?)(px)?$/;

function parseColor(value: string): Rgba | null {
  const match = /^rgba?\(([^)]+)\)$/.exec(value.trim());
  if (!match) return null;
  const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) return null;
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

function formatNumber(n: number) {
  return String(Math.round(n * 1e4) / 1e4);
}

/** The computed form of `value` for `prop` on `el`, e.g. var(--x) → rgb(…). */
function computedFor(el: Element, prop: string, value: string) {
  const style = (el as HTMLElement | SVGElement).style;
  const previous = style.getPropertyValue(prop);
  const priority = style.getPropertyPriority(prop);
  style.setProperty(prop, value);
  const computed = getComputedStyle(el).getPropertyValue(prop);
  if (previous) style.setProperty(prop, previous, priority);
  else style.removeProperty(prop);
  return computed;
}

/** Turns a from/to pair into a function of eased progress (0..1). */
type Interpolator = (progress: number) => string;

function interpolator(
  el: Element,
  prop: string,
  from: string,
  to: string,
): Interpolator | null {
  /* An individual `scale` that was never set computes to "none". */
  const fromValue = prop === "scale" && from === "none" ? "1" : from;

  const a = NUMBER.exec(fromValue.trim());
  const b = NUMBER.exec(to.trim());
  if (a && b) {
    const start = Number(a[1]);
    const end = Number(b[1]);
    const unit = b[2] ?? a[2] ?? "";
    /* Dash offsets move in whole pixels, as in the original, so the stroke
       tip steps cleanly instead of shimmering across subpixels. */
    const snap = prop === "stroke-dashoffset";
    return (p) => {
      const value = start + (end - start) * p;
      return `${snap ? Math.round(value) : formatNumber(value)}${unit}`;
    };
  }

  const startColor = parseColor(fromValue);
  const endColor = parseColor(to) ?? parseColor(computedFor(el, prop, to));
  if (startColor && endColor) {
    return (p) => {
      const [r, g, bl, al] = startColor.map(
        (c, i) => c + (endColor[i] - c) * p,
      );
      return al >= 1
        ? `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(bl)})`
        : `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(bl)}, ${formatNumber(al)})`;
    };
  }

  return null;
}

/** Eased progress of `tween` `elapsed` seconds after it started. */
export function progressAt(tween: Tween, elapsed: number): number {
  const ease = EASES[tween.ease];
  if (tween.duration === 0) return 1;
  const total = tweenDuration(tween);
  const time = Math.min(Math.max(elapsed, 0), total);
  const cycle = tween.duration + tween.repeatDelay;
  let iteration = Math.floor(time / cycle);
  let within = time - iteration * cycle;
  if (iteration > tween.repeat) {
    iteration = tween.repeat;
    within = tween.duration;
  }
  const p = Math.min(1, within / tween.duration);
  /* A yoyo leg plays the forward curve backwards, as GSAP does. */
  return tween.yoyo && iteration % 2 === 1 ? ease(1 - p) : ease(p);
}

/* ---------- playback ---------- */

type Active = {
  segment: Segment;
  /** Per property: the interpolator, or null for values that just switch. */
  tracks: [prop: string, from: string, to: string, lerp: Interpolator | null][];
};

export type Player = {
  /** Stops playback and restores every inline style the timeline changed. */
  revert(): void;
};

export type PlayOptions = {
  /** Number of extra runs; Infinity loops forever. */
  repeat?: number;
  /** Injected for tests; defaults to the browser's clock and frame loop. */
  now?: () => number;
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
};

/**
 * Runs `timeline` from the start. It pauses while the tab is hidden and picks
 * up where it left off, so a background tab doesn't skip whole sequences.
 */
export function play(timeline: Timeline, options: PlayOptions = {}): Player {
  const {
    repeat = 0,
    now = () => performance.now(),
    requestFrame = (cb) => requestAnimationFrame(cb),
    cancelFrame = (id) => cancelAnimationFrame(id),
  } = options;

  const events = buildEvents(timeline);
  const length = timeline.duration();
  /* Original inline value of every property the timeline has written. */
  const originals = new Map<Element, Map<string, [string, string]>>();
  let active: Active[] = [];
  let cursor = 0;
  let iteration = 0;
  let startedAt = now();
  let pausedAt: number | null = null;
  let frame: number | null = null;

  const write = (el: Element, prop: string, value: string) => {
    const style = (el as HTMLElement | SVGElement).style;
    let saved = originals.get(el);
    if (!saved) originals.set(el, (saved = new Map()));
    if (!saved.has(prop)) {
      saved.set(prop, [style.getPropertyValue(prop), style.getPropertyPriority(prop)]);
    }
    style.setProperty(prop, value);
  };

  const restore = () => {
    for (const [el, props] of originals) {
      const style = (el as HTMLElement | SVGElement).style;
      for (const [prop, [value, priority]] of props) {
        if (value) style.setProperty(prop, value, priority);
        else style.removeProperty(prop);
      }
    }
    originals.clear();
  };

  const begin = (segment: Segment) => {
    const { tween, target } = segment;
    const computed = getComputedStyle(target);
    const tracks: Active["tracks"] = [];
    for (const [key, raw] of Object.entries(tween.props)) {
      const prop = kebab(key);
      const to = typeof raw === "number" ? formatNumber(raw) : raw;
      const from = computed.getPropertyValue(prop);
      tracks.push([prop, from, to, tween.duration === 0 ? null : interpolator(target, prop, from, to)]);
    }
    if (tween.duration === 0) {
      for (const [prop, , to] of tracks) write(target, prop, to);
      return;
    }
    /* Values that can't be interpolated switch as soon as the tween starts. */
    for (const [prop, , to, lerp] of tracks) if (!lerp) write(target, prop, to);
    active.push({ segment, tracks });
  };

  const finish = (segment: Segment) => {
    const entry = active.find((a) => a.segment === segment);
    if (!entry) return;
    active = active.filter((a) => a !== entry);
    /* A yoyo with an odd repeat count ends on a backwards leg, back where it
       started. */
    const { yoyo, repeat } = segment.tween;
    const backAtStart = yoyo && repeat % 2 === 1;
    for (const [prop, from, to] of entry.tracks) {
      write(segment.target, prop, backAtStart ? from : to);
    }
  };

  const render = (time: number) => {
    for (let e = events[cursor]; e && e.time <= time; e = events[++cursor]) {
      if (e.kind === "start") begin(e.segment);
      else finish(e.segment);
    }
    for (const { segment, tracks } of active) {
      const p = progressAt(segment.tween, time - segment.start);
      for (const [prop, , , lerp] of tracks) {
        if (lerp) write(segment.target, prop, lerp(p));
      }
    }
  };

  const reset = () => {
    active = [];
    cursor = 0;
    restore();
  };

  const tick = () => {
    frame = null;
    if (pausedAt !== null) return;
    let time = (now() - startedAt) / 1000 - iteration * length;
    /* Crossing the end of a loop: finish this run, wipe the slate, carry on
       into the next run with whatever time is left over. */
    while (length > 0 && time >= length && iteration < repeat) {
      render(length);
      reset();
      iteration += 1;
      time -= length;
    }
    render(time);
    if (length > 0 && (time < length || iteration < repeat)) {
      frame = requestFrame(tick);
    }
  };

  const onVisibility = () => {
    if (document.hidden) {
      if (pausedAt === null) pausedAt = now();
      if (frame !== null) cancelFrame(frame);
      frame = null;
    } else if (pausedAt !== null) {
      startedAt += now() - pausedAt;
      pausedAt = null;
      tick();
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  tick();

  return {
    revert() {
      if (frame !== null) cancelFrame(frame);
      frame = null;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      reset();
    },
  };
}
