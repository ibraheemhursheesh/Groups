import { ChartNoAxesColumn } from "lucide-react";
import { cn, formatCount } from "@/lib/utils";

/** "1 view", "1,234 views": the exact count, for tooltips and screen readers. */
export function viewsLabel(count: number): string {
  return `${count.toLocaleString("en")} ${count === 1 ? "view" : "views"}`;
}

/**
 * How many people have seen a post, as a feed row's action bar shows it: a
 * bar-chart icon with the count shortened beside it (1.2K), or the icon alone
 * while no one has. Not a button: there is nothing to do with it.
 */
export function ViewCount({
  count,
  className,
  iconClassName = "size-4",
}: {
  count: number;
  className?: string;
  iconClassName?: string;
}) {
  const label = viewsLabel(count);
  return (
    <span title={label} className={cn("inline-flex items-center gap-1", className)}>
      <ChartNoAxesColumn aria-hidden className={iconClassName} />
      {count > 0 && (
        <span aria-hidden className="tabular-nums">
          {formatCount(count)}
        </span>
      )}
      <span className="sr-only">{label}</span>
    </span>
  );
}
