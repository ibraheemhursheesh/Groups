import { Timeline } from "./timeline";

/* The choreography of the figure, as four request runs separated by resets:

     1. GET /v1/users  → *.example.com → api.internal  → api service   (blue)
     2. GET /blog      → *.example.com → blog.internal → blog service  (yellow)
     3. GET /v1/users  → *.example.com, blocked by WAF                  (blue → pink)
     4. GET /blog      → *.example.com, blocked by Rate Limit           (yellow → pink)

   Every step finds its elements through data attributes on the SVG
   (data-name, data-from/to, data-at/position), so the markup and the motion
   stay decoupled. Timings are the original's: a line draws at 300px/s, a
   policy row lights up every 0.2s, and a fade takes 0.5s. */

const COLOR = {
  blue: "var(--diagram-blue)",
  yellow: "var(--diagram-yellow)",
  pink: "var(--diagram-pink)",
  muted: "var(--diagram-muted)",
  border: "var(--diagram-border)",
  foreground: "var(--diagram-foreground)",
} as const;

/** Pixels per second for a connector line to draw itself. */
const LINE_SPEED = 300;

export const NODES = [
  "get-blog",
  "blog-internal",
  "blog-service",
  "get-v1-users",
  "api-internal",
  "api-service",
  "example-com",
] as const;

export type NodeName = (typeof NODES)[number];

const byName = (...names: string[]) =>
  names.map((n) => `[data-name="${n}"]`).join(" ");

/* The policy rows' text is filled, but their icons are stroked line icons, so
   "make the icon brighter" means stroke-opacity where the text uses
   fill-opacity. */
const ROW_TEXT = '[data-name="traffic-policy"] [data-name="text"]';
const ROW_DOT = '[data-name="traffic-policy"] [data-name="circle"]';
const ROW_ICON = '[data-name="traffic-policy"] [data-name="icon"]';

export function createScenes(root: Element) {
  const all = (selector: string) => Array.from(root.querySelectorAll(selector));
  const one = (selector: string) => {
    const el = root.querySelector(selector);
    if (!el) throw new Error(`traffic-flow: nothing matches ${selector}`);
    return el;
  };

  /** Brings a node up from its dimmed resting opacity. */
  const reveal = (node: NodeName) => new Timeline().to(one(byName(node)), { opacity: 1 });

  /** Fades the outline of a node's traffic-policy panel to `stroke`. */
  const outline = (node: NodeName, stroke: string) =>
    new Timeline().to(one(byName(node, "traffic-policy", "outline")), {
      duration: 0.5,
      stroke,
    });

  /**
   * Draws the connector from one node to the next: the source dot pops in,
   * the line strokes itself, then the destination dot pops in.
   */
  const connect = (from: NodeName, to: NodeName, color: string) => {
    const line = one(
      `[data-name="line"][data-from="${from}"][data-to="${to}"]`,
    ) as SVGGeometryElement;
    const start = one(`g[data-at="${from}"][data-position="out"]`);
    const end = one(`g[data-at="${to}"][data-position="in"]`);
    const length = line.getTotalLength();

    return new Timeline({ duration: length / LINE_SPEED })
      .set([start, end], {
        fill: color,
        scale: 0,
        opacity: 1,
        transformOrigin: "center",
        transformBox: "fill-box",
      })
      .set(line, {
        stroke: color,
        strokeDasharray: length,
        strokeDashoffset: length,
        opacity: 1,
      })
      .to(start, { scale: 1, ease: "power4.out" })
      .to(line, { strokeDashoffset: 0, ease: "sine.out" }, "<")
      .to(end, { scale: 1, ease: "power4.out" });
  };

  /**
   * Runs a request through a node's traffic policy: each rule flashes in turn
   * and its dot takes the request's color. With `failAt`, that rule turns pink
   * and the run stops there, like a blocked request.
   */
  const evaluate = (
    node: NodeName,
    {
      color,
      skip = [],
      failAt,
    }: { color: string; skip?: string[]; failAt?: string },
  ) => {
    const tl = new Timeline().add(outline(node, COLOR.muted));

    for (const row of all(`${byName(node, "traffic-policy")} > g[data-name]`)) {
      const name = (row as SVGElement).dataset.name ?? "";
      const dot = row.querySelector('[data-name="circle"]');
      const text = row.querySelector('[data-name="text"]');
      const icon = row.querySelector('[data-name="icon"]');

      if (name === failAt) {
        const fail = { duration: 0.15, opacity: 1, ease: "power1.inOut" } as const;
        tl.to([dot, text], { ...fail, fillOpacity: 1, fill: COLOR.pink }, "<0.2")
          .to(icon, { ...fail, strokeOpacity: 1, stroke: COLOR.pink }, "<")
          .wait(1);
        return tl;
      }

      /* Brighten, hold for 0.1s, then settle back. */
      const flash = {
        duration: 0.15,
        opacity: 1,
        yoyo: true,
        repeat: 1,
        repeatDelay: 0.1,
        ease: "power1.inOut",
      } as const;
      tl.to([dot, text], { ...flash, fillOpacity: 1 }, "<0.2").to(
        icon,
        { ...flash, strokeOpacity: 1 },
        "<",
      );
      if (!skip.includes(name)) tl.to(dot, { fill: color }, "<");
    }

    return tl.add(outline(node, COLOR.border));
  };

  /** Dims everything back to the idle state, ready for the next request. */
  const reset = (duration: number) =>
    new Timeline({ duration })
      .to(all(NODES.map((n) => byName(n)).join(",")), { opacity: 0.3 }, 0)
      .to(all('[data-name="line"], [data-type="circle"]'), { opacity: 0 }, 0)
      .to(all(`${ROW_DOT}, ${ROW_TEXT}`), { fill: COLOR.muted }, 0)
      .to(all(ROW_ICON), { stroke: COLOR.muted }, 0)
      .to(all(ROW_TEXT), { fill: COLOR.foreground, fillOpacity: 0.7 }, 0)
      .to(all(ROW_ICON), { stroke: COLOR.foreground, strokeOpacity: 0.7 }, 0);

  const apiRequest = () =>
    new Timeline()
      .add(reveal("get-v1-users"))
      .add(connect("get-v1-users", "example-com", COLOR.blue), "<")
      .add(reveal("example-com"), "-=0.7")
      .add(
        evaluate("example-com", {
          color: COLOR.blue,
          skip: ["modify-headers", "compression"],
        }),
        "<",
      )
      .add(connect("example-com", "api-internal", COLOR.blue), ">-0.5")
      .add(reveal("api-internal"), "-=0.5")
      .add(evaluate("api-internal", { color: COLOR.blue }), "<")
      .add(connect("api-internal", "api-service", COLOR.blue), ">-0.5")
      .add(reveal("api-service"), "-=0.5")
      .wait(1);

  const blogRequest = () =>
    new Timeline()
      .add(reveal("get-blog"))
      .add(connect("get-blog", "example-com", COLOR.yellow), "<")
      .add(reveal("example-com"), "-=0.3")
      .add(evaluate("example-com", { color: COLOR.yellow }), "<")
      .add(connect("example-com", "blog-internal", COLOR.yellow), ">-0.5")
      .add(reveal("blog-internal"), "-=0.9")
      .add(evaluate("blog-internal", { color: COLOR.yellow }), "<")
      .add(connect("blog-internal", "blog-service", COLOR.yellow), ">-0.5")
      .add(reveal("blog-service"), "-=0.5")
      .wait(1);

  const apiRequestBlockedByWaf = () =>
    new Timeline()
      .add(reveal("get-v1-users"))
      .add(connect("get-v1-users", "example-com", COLOR.blue), "<")
      .add(reveal("example-com"), "-=0.7")
      .add(evaluate("example-com", { color: COLOR.blue, failAt: "waf" }), "<");

  const blogRequestRateLimited = () =>
    new Timeline()
      .add(reveal("get-blog"))
      .add(connect("get-blog", "example-com", COLOR.yellow), "<")
      .add(reveal("example-com"), "-=0.3")
      .add(
        evaluate("example-com", { color: COLOR.yellow, failAt: "rate-limit" }),
        "<",
      );

  return {
    apiRequest,
    blogRequest,
    apiRequestBlockedByWaf,
    blogRequestRateLimited,
    reset,

    /** One full cycle of the figure (~15.7s); play it on repeat. */
    loop: () =>
      new Timeline()
        .add(apiRequest())
        .add(reset(0.5))
        .add(blogRequest())
        .add(reset(0.5))
        .add(apiRequestBlockedByWaf())
        .add(reset(0.5))
        .add(blogRequestRateLimited())
        .add(reset(0.5)),

    /** Everything lit and connected at once, for prefers-reduced-motion. */
    still: () =>
      new Timeline({ duration: 0 })
        .to(all(NODES.map((n) => byName(n)).join(",")), { opacity: 1 }, 0)
        .to(all('[data-name="line"], [data-type="circle"]'), { opacity: 1 }, 0)
        .to(all('[data-type="circle"][data-color="yellow"]'), { fill: COLOR.yellow }, 0)
        .to(all('[data-type="circle"]:not([data-color="yellow"])'), { fill: COLOR.blue }, 0)
        .to(all(`${ROW_DOT}, ${ROW_TEXT}`), { fill: COLOR.muted }, 0)
        .to(all(ROW_TEXT), { fill: COLOR.foreground, fillOpacity: 1 }, 0)
        .to(all(ROW_ICON), { stroke: COLOR.foreground, strokeOpacity: 1 }, 0),
  };
}
