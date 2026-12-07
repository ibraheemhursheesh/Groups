"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const EASING = "cubic-bezier(0.4, 0, 0.2, 1)";
const DURATION_MS = 400;
// How far the numbers travel: about one line of text.
const ROLL_PX = 16;
// A count that mounts this soon after the click that caused it rolls in
// (a post going from 0 to 1 like, where the count was not shown before).
const FRESH_ROLL_MS = 250;

type Outgoing = {
  /** The value shown before the change, which slides out (0 shows nothing). */
  value: number;
  /** True when the number went up: both values move up, otherwise down. */
  up: boolean;
  /** Changes on every roll, so a quick second change restarts the animation. */
  key: number;
};

/** True when the browser can run the roll and the user hasn't asked for less motion. */
export function canAnimate() {
  return (
    typeof window !== "undefined" &&
    typeof Element.prototype.animate === "function" &&
    !(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false)
  );
}

function isFresh(rollKey: number) {
  return rollKey > 0 && performance.now() - rollKey < FRESH_ROLL_MS;
}

/**
 * A number that rolls to its new value: the new one slides in as the old one
 * slides out, upward when it grows and downward when it shrinks. It rolls only
 * when `rollKey` changes, so the caller decides which changes animate (the
 * user's own click) and which just update (live counts from other people).
 * Pass `performance.now()` at the moment of the click as `rollKey`.
 *
 * A value of 0 shows nothing, and nothing is rendered once it has rolled away.
 * `onRollEnd` runs when a roll finishes, so a caller can keep a container on
 * screen until a count rolling down to 0 has left.
 */
export function AnimatedCount({
  value,
  rollKey,
  render = (n) => n,
  className,
  onRollEnd,
}: {
  value: number;
  rollKey: number;
  render?: (value: number) => ReactNode;
  className?: string;
  onRollEnd?: () => void;
}) {
  const onRollEndRef = useRef(onRollEnd);
  useLayoutEffect(() => {
    onRollEndRef.current = onRollEnd;
  });
  const incomingRef = useRef<HTMLSpanElement>(null);
  const outgoingRef = useRef<HTMLSpanElement>(null);
  const running = useRef<Animation[]>([]);
  const [outgoing, setOutgoing] = useState<Outgoing | null>(() =>
    value > 0 && isFresh(rollKey) && canAnimate() ? { value: 0, up: true, key: rollKey } : null,
  );
  const [shown, setShown] = useState({ value, rollKey });

  // Derived from props during render, so the old and new values are on screen
  // together from the very first frame of the change.
  if (value !== shown.value || rollKey !== shown.rollKey) {
    if (rollKey !== shown.rollKey && value !== shown.value && canAnimate()) {
      setOutgoing({ value: shown.value, up: value > shown.value, key: rollKey });
    }
    setShown({ value, rollKey });
  }

  useLayoutEffect(() => {
    if (!outgoing) return;
    for (const animation of running.current) animation.cancel();
    const direction = outgoing.up ? 1 : -1;
    const timing = { duration: DURATION_MS, easing: EASING };
    const animations: Animation[] = [];

    const incoming = incomingRef.current?.animate(
      [
        { opacity: 0, transform: `translateY(${direction * ROLL_PX}px)` },
        { opacity: 1, transform: "translateY(0)" },
      ],
      timing,
    );
    if (incoming) animations.push(incoming);

    const leaving = outgoingRef.current?.animate(
      [
        { opacity: 1, transform: "translateY(0)" },
        { opacity: 0, transform: `translateY(${-direction * ROLL_PX}px)` },
      ],
      // Stays hidden after it ends, until the element is removed below.
      { ...timing, fill: "forwards" },
    );
    if (leaving) animations.push(leaving);

    running.current = animations;
    const { key } = outgoing;
    const done = leaving ?? incoming;
    done?.finished
      .then(() => {
        setOutgoing((current) => (current?.key === key ? null : current));
        onRollEndRef.current?.();
      })
      .catch(() => {}); // cancelled by a newer change, which takes over
  }, [outgoing]);

  useLayoutEffect(
    () => () => {
      for (const animation of running.current) animation.cancel();
    },
    [],
  );

  const showOutgoing = outgoing !== null && outgoing.value > 0;
  if (value <= 0 && !showOutgoing) return null;

  return (
    <span className={cn("relative inline-flex tabular-nums", className)}>
      <span ref={incomingRef}>
        {/* 555 */}
        {value > 0 ? render(value) : null}
      </span>
      {showOutgoing && (
        <span
          key={outgoing.key}
          ref={outgoingRef}
          aria-hidden
          className="absolute left-0 top-0 whitespace-nowrap"
        >
          {render(outgoing.value)}
        </span>
      )}
    </span>
  );
}
