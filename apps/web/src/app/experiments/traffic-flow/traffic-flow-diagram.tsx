"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import {
  Ban,
  BrickWall,
  Cloud,
  Earth,
  Forward,
  List,
  ListIndentIncrease,
  MapPin,
  Minimize2,
  PencilLine,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { createScenes, type NodeName } from "./scenes";
import { play } from "./timeline";
import styles from "./traffic-flow.module.css";

/* Geometry, in the 836 × 290 viewBox of the original figure.

   Three columns split by two rules at x=150 and x=686: the internet (request
   pills), the gateway (endpoints with their traffic policies) and your cloud
   (service pills). Rows are 26px apart and every text baseline sits 4px below
   the centre of its row. */

const PILL = { width: 132, height: 35 };
const ENDPOINT = { width: 215, header: 34, row: 26, padding: 9, radius: 11.5 };

type Row = { name: string; label: string; Icon: LucideIcon };

const EXAMPLE_COM_ROWS: Row[] = [
  { name: "ip-blocklist", label: "IP Blocklist", Icon: MapPin },
  { name: "rate-limit", label: "Rate Limit", Icon: Ban },
  { name: "waf", label: "WAF", Icon: BrickWall },
  { name: "modify-headers", label: "Modify Headers", Icon: ListIndentIncrease },
  { name: "compression", label: "Compression", Icon: Minimize2 },
  { name: "forward", label: "Forward", Icon: Forward },
];

const BLOG_INTERNAL_ROWS: Row[] = [
  { name: "find-replace", label: "Find & Replace", Icon: RefreshCw },
];

const API_INTERNAL_ROWS: Row[] = [
  { name: "url-rewrite", label: "URL Rewrite", Icon: PencilLine },
  { name: "log", label: "Log", Icon: List },
];

/* Connectors: 12px-radius elbows between the out-dot of one node and the
   in-dot of the next. */
const LINES: { from: NodeName; to: NodeName; color: "blue" | "yellow"; d: string }[] = [
  { from: "get-blog", to: "example-com", color: "yellow", d: "M133 92h72" },
  {
    from: "get-v1-users",
    to: "example-com",
    color: "blue",
    d: "M133 196h23c6.627 0 12-5.373 12-12v-80c0-6.627 5.373-12 12-12h25",
  },
  {
    from: "example-com",
    to: "blog-internal",
    color: "yellow",
    d: "M401 256h5c6.627 0 12-5.373 12-12v-140c0-6.627 5.373-12 12-12h25",
  },
  {
    from: "example-com",
    to: "api-internal",
    color: "blue",
    d: "M401 256h5c6.627 0 12-5.373 12-12v-36c0-6.627 5.373-12 12-12h25",
  },
  {
    from: "blog-internal",
    to: "blog-service",
    color: "yellow",
    d: "M651 126h5c6.627 0 12-5.373 12-12v-10c0-6.627 5.373-12 12-12h23",
  },
  {
    from: "api-internal",
    to: "api-service",
    color: "blue",
    d: "M651 256h5c6.627 0 12-5.373 12-12v-36c0-6.627 5.373-12 12-12h23",
  },
];

/* Where the connectors start and end. "both" dots are shared by the blue and
   the yellow request. */
const DOTS: {
  cx: number;
  cy: number;
  at: NodeName;
  position: "in" | "out";
  color: "blue" | "yellow" | "both";
}[] = [
  { cx: 205, cy: 92, at: "example-com", position: "in", color: "both" },
  { cx: 401, cy: 256, at: "example-com", position: "out", color: "both" },
  { cx: 133, cy: 196, at: "get-v1-users", position: "out", color: "blue" },
  { cx: 133, cy: 92, at: "get-blog", position: "out", color: "yellow" },
  { cx: 455, cy: 196, at: "api-internal", position: "in", color: "blue" },
  { cx: 651, cy: 256, at: "api-internal", position: "out", color: "blue" },
  { cx: 651, cy: 126, at: "blog-internal", position: "out", color: "yellow" },
  { cx: 455, cy: 92, at: "blog-internal", position: "in", color: "yellow" },
  { cx: 703, cy: 92, at: "blog-service", position: "in", color: "yellow" },
  { cx: 703, cy: 196, at: "api-service", position: "in", color: "blue" },
];

/** A request or service capsule, positioned by its top-left corner. */
function Pill({ name, x, y, label }: { name: NodeName; x: number; y: number; label: string }) {
  const shape = { x, y, width: PILL.width, height: PILL.height, rx: PILL.height / 2 };
  return (
    <g data-name={name} opacity={0.3}>
      <rect data-name="background" {...shape} fill="var(--diagram-surface)" />
      <rect data-name="outline" {...shape} stroke="var(--diagram-border)" />
      <text
        data-name="text"
        x={x + PILL.width / 2}
        y={y + PILL.height / 2 + 4}
        textAnchor="middle"
        fill="var(--diagram-foreground)"
        fillOpacity={0.7}
      >
        {label}
      </text>
    </g>
  );
}

/** One rule in a traffic policy: status dot, name, and icon on the right. */
function PolicyRow({ row, x, cy }: { row: Row; x: number; cy: number }) {
  const { Icon } = row;
  const iconSize = 15;
  return (
    <g data-name={row.name}>
      <circle
        data-name="circle"
        cx={x + 19.5}
        cy={cy}
        r={4}
        fill="var(--diagram-muted)"
        opacity={0.6}
      />
      <text
        data-name="text"
        x={x + 37.5}
        y={cy + 4}
        fill="var(--diagram-foreground)"
        fillOpacity={0.7}
      >
        {row.label}
      </text>
      <Icon
        data-name="icon"
        x={x + 191.5 - iconSize / 2}
        y={cy - iconSize / 2}
        size={iconSize}
        absoluteStrokeWidth
        strokeWidth={1}
        color="var(--diagram-foreground)"
        strokeOpacity={0.5}
      />
    </g>
  );
}

/** An endpoint card: URL header on top, its traffic policy panel below. */
function Endpoint({
  name,
  x,
  y,
  url,
  rows,
}: {
  name: NodeName;
  x: number;
  y: number;
  url: string;
  rows: Row[];
}) {
  const panelY = y + ENDPOINT.header;
  const panelHeight = rows.length * ENDPOINT.row + ENDPOINT.padding;
  const outer = {
    x,
    y,
    width: ENDPOINT.width,
    height: ENDPOINT.header + panelHeight,
    rx: ENDPOINT.radius,
  };
  const panel = { x, y: panelY, width: ENDPOINT.width, height: panelHeight, rx: ENDPOINT.radius };

  return (
    <g data-name={name} opacity={0.3}>
      <rect data-name="background" {...outer} fill="var(--diagram-surface-sunken)" />
      <rect data-name="outline" {...outer} stroke="var(--diagram-border)" />
      <text
        data-name="text"
        className={styles.url}
        x={x + 37.5}
        y={y + 21.5}
        fill="var(--diagram-foreground)"
      >
        {url}
      </text>
      <g data-name="traffic-policy">
        <rect data-name="background" {...panel} fill="var(--diagram-surface)" />
        <rect data-name="outline" {...panel} stroke="var(--diagram-border)" />
        {rows.map((row, i) => (
          <PolicyRow
            key={row.name}
            row={row}
            x={x}
            cy={panelY + 17.5 + i * ENDPOINT.row}
          />
        ))}
      </g>
    </g>
  );
}

/** A connector end: a solid dot inside a soft halo that breathes. */
function Dot({ cx, cy, at, position, color }: (typeof DOTS)[number]) {
  return (
    <g data-type="circle" data-color={color} data-at={at} data-position={position}>
      <circle
        cx={cx}
        cy={cy}
        r={8}
        opacity={0.2}
        className={styles.halo}
        style={{ transformOrigin: `${cx}px ${cy}px` }}
      />
      <circle cx={cx} cy={cy} r={4} />
    </g>
  );
}

/** Column headings: an icon over a label, centred on the column. */
function ColumnHeading({ x, label, children }: { x: number; label: string; children: React.ReactNode }) {
  return (
    <g>
      {children}
      <text
        x={x}
        y={46}
        textAnchor="middle"
        fill="var(--diagram-foreground)"
        fillOpacity={0.5}
      >
        {label}
      </text>
    </g>
  );
}

function useInView(ref: RefObject<Element | null>) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) =>
      setInView(entry.isIntersecting),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return inView;
}

const MOTION_OK = "(prefers-reduced-motion: no-preference)";

function usePrefersReducedMotion() {
  const motionOk = useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(MOTION_OK);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(MOTION_OK).matches,
    () => true,
  );
  return !motionOk;
}

export function TrafficFlowDiagram() {
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref);
  const reducedMotion = usePrefersReducedMotion();

  /* Start from scratch every time the figure scrolls into view, and put every
     element back to its markup state when it scrolls away. Layout effect so
     the first frame is painted already in its starting state. */
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!inView || !svg) return;
    const scenes = createScenes(svg);
    const player = reducedMotion
      ? play(scenes.still())
      : play(scenes.loop(), { repeat: Infinity });
    return () => player.revert();
  }, [inView, reducedMotion]);

  const iconColor = {
    color: "var(--diagram-foreground)",
    strokeOpacity: 0.5,
    absoluteStrokeWidth: true,
    strokeWidth: 2,
  } as const;

  return (
    <svg
      ref={ref}
      width="836"
      height="290"
      viewBox="0 0 836 290"
      fill="none"
      role="img"
      aria-label="Endpoints and Traffic Policy"
      className={`${styles.diagram} h-auto w-full`}
    >
      <title>Endpoints and Traffic Policy</title>

      <path
        data-name="dividing-lines"
        stroke="#737373"
        strokeLinecap="round"
        strokeOpacity={0.25}
        strokeWidth={2}
        d="M150 1v288M686 1v288"
      />

      <ColumnHeading x={66.5} label="the internet">
        <Earth x={52} y={1.5} size={29} {...iconColor} />
      </ColumnHeading>
      <ColumnHeading x={418.5} label="ngrok cloud service">
        {/* A plain heavy lowercase "n" standing in for the gateway's mark. */}
        <path
          fill="var(--diagram-foreground)"
          fillOpacity={0.5}
          d="M406.5 27.5V4.5h7v2.7c1.6-1.8 4-2.7 7-2.7 6.2 0 10 3.9 10 10.3v12.7h-7.2V16.1c0-3.2-1.6-4.9-4.4-4.9-3.1 0-5.3 2-5.3 5.4v10.9Z"
        />
      </ColumnHeading>
      <ColumnHeading x={770.5} label="your cloud">
        <Cloud x={753.7} y={-0.8} size={33.6} {...iconColor} />
      </ColumnHeading>

      <Pill name="get-v1-users" x={0.5} y={178.5} label="GET /v1/users" />
      <Pill name="get-blog" x={0.5} y={74.5} label="GET /blog" />

      <Endpoint
        name="example-com"
        x={185.5}
        y={74.5}
        url="https://*.example.com"
        rows={EXAMPLE_COM_ROWS}
      />
      <Endpoint
        name="api-internal"
        x={435.5}
        y={178.5}
        url="https://api.internal"
        rows={API_INTERNAL_ROWS}
      />
      <Endpoint
        name="blog-internal"
        x={435.5}
        y={74.5}
        url="https://blog.internal"
        rows={BLOG_INTERNAL_ROWS}
      />

      <Pill name="blog-service" x={703.5} y={74.5} label="blog service" />
      <Pill name="api-service" x={703.5} y={178.5} label="api service" />

      {/* Lines sit above the cards and dots above the lines, so a connector
          always ends under its dot. */}
      {LINES.map(({ from, to, color, d }) => (
        <path
          key={`${from}-${to}`}
          data-name="line"
          data-from={from}
          data-to={to}
          data-color={color}
          stroke={`var(--diagram-${color})`}
          strokeWidth={2}
          opacity={0}
          d={d}
        />
      ))}

      {DOTS.map((dot) => (
        <Dot key={`${dot.at}-${dot.position}`} {...dot} />
      ))}
    </svg>
  );
}
