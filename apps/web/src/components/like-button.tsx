"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnimatedCount, canAnimate } from "@/components/animated-count";

// Material "standard" curve: quick start, long gentle settle.
const EASING = "cubic-bezier(0.4, 0, 0.2, 1)";
const HEART_MS = 600;

type Props = {
  liked: boolean;
  count: number;
  onToggle: () => void;
  className?: string;
  /** Size of the heart, e.g. "size-5". Defaults to "size-4". */
  iconClassName?: string;
  /**
   * Show the count beside the heart. Turn off where the page shows it
   * elsewhere, and roll that copy with <AnimatedCount>.
   */
  showCount?: boolean;
};

/**
 * Heart button with a like count. Liking pops the heart (shrink, overshoot,
 * settle) and sends a ring out from behind it; the count rolls to its new
 * value, upward when liking and downward when unliking. Counts that change
 * because someone else liked the post update without animating.
 */
export function LikeButton({
  liked,
  count,
  onToggle,
  className,
  iconClassName = "size-4",
  showCount = true,
}: Props) {
  const heartRef = useRef<HTMLSpanElement>(null);
  const ringRef = useRef<HTMLSpanElement>(null);
  const running = useRef<Animation[]>([]);
  // When the user last clicked, and whether that click liked the post.
  const [tap, setTap] = useState({ at: 0, liking: false });

  const handleClick = () => {
    setTap({ at: performance.now(), liking: !liked });
    onToggle();
  };

  useLayoutEffect(() => {
    if (!tap.liking || !canAnimate()) return;
    const heart = heartRef.current;
    const ring = ringRef.current;
    if (!heart || !ring) return;
    for (const animation of running.current) animation.cancel();
    const timing = { duration: HEART_MS, easing: EASING };

    const pop = heart.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(0.7)" },
        { transform: "scale(1.2)" },
        { transform: "scale(1)" },
      ],
      timing,
    );
    // A solid circle grows behind the heart, then its inset shadow thins from
    // the centre outward, leaving a ring that fades as it expands. A shadow as
    // thick as the radius fills the circle.
    const solid = `inset 0 0 0 ${ring.offsetWidth / 2}px currentColor`;
    const burst = ring.animate(
      [
        { opacity: 0, transform: "scale(0)", boxShadow: solid },
        { opacity: 0.5, offset: 0.25 },
        { transform: "scale(1.5)", boxShadow: solid, offset: 0.5 },
        { opacity: 0.5, offset: 0.75 },
        { opacity: 0, transform: "scale(1.5)", boxShadow: "inset 0 0 0 0px currentColor" },
      ],
      timing,
    );
    running.current = [pop, burst];
  }, [tap]);

  useLayoutEffect(
    () => () => {
      for (const animation of running.current) animation.cancel();
    },
    [],
  );

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={liked}
      aria-label={`${liked ? "Unlike" : "Like"} (${count} ${count === 1 ? "like" : "likes"})`}
      className={cn("inline-flex items-center", liked && "text-red-500", className)}
    >
      <span className={cn("relative inline-flex shrink-0", iconClassName)}>
        <span
          ref={ringRef}
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full text-red-500 opacity-0"
        />
        <span ref={heartRef} className="relative inline-flex">
          <Heart className={cn(iconClassName, liked && "fill-red-500 text-red-500")} />
        </span>
      </span>
      {showCount && <AnimatedCount value={count} rollKey={tap.at} className="ml-1.5" />}
    </button>
  );
}
