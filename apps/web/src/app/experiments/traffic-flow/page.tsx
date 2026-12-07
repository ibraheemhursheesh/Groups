import type { Metadata } from "next";
import { JetBrains_Mono } from "next/font/google";
import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import { TrafficFlowDiagram } from "./traffic-flow-diagram";
import styles from "./traffic-flow.module.css";

export const metadata: Metadata = {
  title: "Traffic flow · Experiments",
  description:
    "Replica of an animated SVG figure: requests flowing through endpoints and their traffic policies.",
};

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});

const NOTES = [
  "One inline SVG. Every node, line and dot carries data attributes (data-name, data-from/to, data-at/position) that the animation selects on — the markup knows nothing about the motion.",
  "Apart from the halo behind each dot, which breathes with a CSS keyframe, everything moves through a GSAP-style JavaScript timeline that writes inline styles: opacity, fill, stroke, scale and stroke-dashoffset.",
  "A connector draws itself by setting stroke-dasharray and stroke-dashoffset to the path's length and easing the offset to 0 at 300px/s (sine.out), stepping in whole pixels. The dots at either end pop from scale 0 (power4.out).",
  "Inside an endpoint the policy rows flash one after another, 0.2s apart: 0.15s up, a 0.1s hold, 0.15s back, and the dot takes the request's color. A blocking rule turns pink and the request stops there.",
  "Four requests loop forever (about 15.7s): API OK, blog OK, API blocked by the WAF, blog rate limited, with a 0.5s fade back to idle between them.",
  "It starts when the figure scrolls into view and resets when it leaves, so it always plays from the top. With reduced motion it shows everything lit instead.",
];

export default function TrafficFlowExperimentPage() {
  return (
    <main className={cn(mono.variable, styles.stage, "min-h-screen")}>
      <section className="flex flex-col items-center justify-center gap-10 px-4 py-12 sm:gap-20 sm:py-20">
        <div className="relative flex w-full max-w-270 flex-col items-center gap-4">
          <div className="relative flex flex-col items-center gap-3">
            <div
              className={cn(
                styles.badge,
                "grid size-12 place-items-center rounded-xl",
              )}
            >
              <Globe className="size-8" absoluteStrokeWidth strokeWidth={2} />
            </div>
            <span
              className={cn(
                styles.mono,
                styles.accent,
                "text-[0.8125rem] font-medium tracking-wider uppercase",
              )}
            >
              Endpoints &amp; Traffic Policy
            </span>
          </div>
          <h2
            className={cn(
              styles.serif,
              "max-w-sm text-center text-4xl leading-none max-md:text-balance md:max-w-lg md:text-5xl",
            )}
          >
            Route, transform, and authenticate your traffic.
          </h2>
          <p
            className={cn(
              styles.body,
              "w-full max-w-sm text-center text-base md:max-w-lg md:text-xl",
            )}
          >
            No more cryptic nginx configs or Lua plugins. Everything is a URL
            with traffic rules you attach. Compose them together and offload
            processing to ngrok&rsquo;s cloud gateway.
          </p>
        </div>

        {/* minmax(0, 1fr) tracks let the 836px figure shrink to the column
            instead of stretching the grid to its intrinsic width. */}
        <div className="grid w-full max-w-270 grid-cols-[minmax(0,1fr)] gap-4">
          <figure
            className={cn(
              styles.card,
              "relative grid w-full grid-cols-[minmax(0,1fr)] place-items-center rounded-xl py-12",
            )}
          >
            <figcaption
              className={cn(
                styles.card,
                styles.mono,
                styles.muted,
                "absolute top-0 left-1/2 min-w-max -translate-x-1/2 -translate-y-1/2 rounded-sm px-2 py-1 text-center text-[0.8125rem] italic",
              )}
            >
              Fig. 1 &ndash; Traffic flows through{" "}
              <br className="block sm:hidden" />
              Endpoints &amp; Traffic Policy
            </figcaption>
            <div className="w-209 max-w-[calc(100%-2rem)]">
              <div className="animate-in fade-in duration-300 ease-out">
                <TrafficFlowDiagram />
              </div>
            </div>
          </figure>
        </div>

        <div className="w-full max-w-270 space-y-3">
          <h3 className="text-sm font-semibold">How the original is built</h3>
          <ul className={cn(styles.body, "space-y-2 text-sm")}>
            {NOTES.map((note) => (
              <li key={note} className="flex gap-2">
                <span aria-hidden className={cn(styles.muted, "select-none")}>
                  &bull;
                </span>
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}
