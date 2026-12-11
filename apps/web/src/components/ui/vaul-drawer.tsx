"use client";

import { useEffect, useRef, useState } from "react";
import { Drawer } from "vaul";
import { cn } from "@/lib/utils";

const BREAKPOINT = 768;

export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < BREAKPOINT);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  return isMobile;
}

/**
 * Makes the Android/browser Back button (and back-swipe gesture) close an open
 * drawer instead of navigating the page. While `open`, a throwaway history entry
 * is pushed; pressing Back pops it and we fire `onClose` rather than leaving the
 * page. Closing the drawer any other way (tap-outside, swipe, selecting an item)
 * pops that entry back off so history stays balanced.
 *
 * Drawers stack: one opened from inside another (a post's menu in the search
 * sheet) pushes its entry on top, and Back closes only the top one. Each entry
 * records how many drawers deep it is, so a drawer can tell Back taking its
 * own entry from Back taking one above it.
 *
 * `onBack`, when given, is asked first when Back takes the drawer's entry:
 * returning true means the drawer stepped back within itself (from a post to
 * the list it came from) and stays open, so the entry goes back on for the
 * next Back to take.
 */
export function useBackButtonClose(
  open: boolean,
  onClose: () => void,
  onBack?: () => boolean,
) {
  // Kept in refs so the effect depends only on `open`; an inline onClose that
  // changes identity every render must not tear the history entry down and
  // rebuild it while the drawer is still open.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!open) return;

    const depth = drawerDepth() + 1;
    const push = () =>
      // Spread the existing state so Next's router internals survive the push.
      window.history.pushState(
        { ...window.history.state, __drawerDepth: depth },
        "",
      );
    push();

    const onPopState = () => {
      // Back took the entry of a drawer opened from this one, not this one's.
      if (drawerDepth() >= depth) return;
      if (onBackRef.current?.()) {
        push();
        return;
      }
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPopState);

    return () => {
      window.removeEventListener("popstate", onPopState);
      // Back already popped our entry, so only pop it ourselves when the
      // drawer was closed by some other means.
      if (drawerDepth() >= depth) {
        window.history.back();
      }
    };
  }, [open]);
}

/** How many drawers' entries the current history entry is stacked on. */
function drawerDepth(): number {
  const depth = window.history.state?.__drawerDepth;
  return typeof depth === "number" ? depth : 0;
}

// How far a finger travels before its gesture counts as sideways or up-down.
const AXIS_LOCK_DISTANCE = 6;

/**
 * Lets something that swipes sideways (a tab pager) live inside a drawer.
 * vaul has no axis lock: it moves the sheet on any downward travel, so a
 * slightly diagonal swipe between tabs would drag the drawer along with it.
 * Spread the returned handlers on the element wrapping the swipeable area:
 * each touch starts with vaul held off; once it has moved far enough to tell,
 * a mostly vertical one is handed back to vaul (scrolling, or dragging the
 * sheet closed) and a mostly horizontal one is left to the pager.
 *
 * vaul checks for `data-vaul-no-drag` on every move until it starts dragging,
 * and these React handlers run before its own, which sit further up the tree.
 */
export function useDrawerSwipeGuard() {
  const start = useRef<{ x: number; y: number } | null>(null);
  const decided = useRef(false);

  const release = (el: HTMLElement) => {
    el.removeAttribute("data-vaul-no-drag");
    start.current = null;
    decided.current = false;
  };

  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      start.current = { x: e.clientX, y: e.clientY };
      decided.current = false;
      e.currentTarget.setAttribute("data-vaul-no-drag", "");
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!start.current || decided.current) return;
      const dx = Math.abs(e.clientX - start.current.x);
      const dy = Math.abs(e.clientY - start.current.y);
      if (Math.max(dx, dy) < AXIS_LOCK_DISTANCE) return;
      decided.current = true;
      if (dy >= dx) e.currentTarget.removeAttribute("data-vaul-no-drag");
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => release(e.currentTarget),
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) =>
      release(e.currentTarget),
  };
}

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** True for elements that bring up the on-screen keyboard. */
function isTextField(el: EventTarget | null): el is HTMLElement {
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

/** Scrolls `container` just enough to show its focused text field, if it has one. */
function revealFocusedField(container: HTMLElement | null) {
  const field = document.activeElement;
  if (!container || !isTextField(field) || !container.contains(field)) return;

  const margin = 16;
  const box = container.getBoundingClientRect();
  const rect = field.getBoundingClientRect();
  if (rect.top < box.top + margin) {
    container.scrollTop -= box.top + margin - rect.top;
  } else if (rect.bottom > box.bottom - margin) {
    // A field taller than the scroll area keeps its top edge in view.
    container.scrollTop += Math.min(
      rect.bottom - (box.bottom - margin),
      rect.top - (box.top + margin),
    );
  }
}

/**
 * Keeps an open sheet above the on-screen keyboard.
 *
 * Mobile browsers (iOS Safari, and Android Chrome by default) don't resize the
 * layout viewport for the keyboard: it slides over the page and only
 * `visualViewport` shrinks, and the browser may pan the page to show the focused
 * field. A `bottom-0` sheet then sits partly behind the keyboard with its top
 * pushed off-screen, hiding the field being typed in. vaul's own
 * `repositionInputs` ignores that pan, so it is turned off and this takes over:
 * it pins the sheet's bottom edge to the bottom of the visible area
 * (`--keyboard-inset`), caps its height to that area (`--visible-height`), and
 * scrolls the focused field into view inside the sheet.
 */
function useKeepAboveKeyboard(
  open: boolean,
  sheetRef: React.RefObject<HTMLDivElement | null>,
  scrollRef: React.RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;

    let frame = 0;
    let sheet: HTMLDivElement | null = null;
    let lastHeight = viewport.height;
    let revealPending = true;

    const sync = () => {
      frame = 0;
      // Read on each frame: the portal mounts the sheet a render after `open`.
      sheet = sheetRef.current;
      if (!sheet) return;

      // The part of the layout viewport below the visible area: the keyboard.
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      sheet.style.setProperty("--keyboard-inset", `${inset}px`);
      sheet.style.setProperty("--visible-height", `${viewport.height}px`);

      // Reveal when a field gains focus or the keyboard changes size, but not
      // on a plain pan, or the form would jump back while the user scrolls it.
      if (revealPending || Math.abs(viewport.height - lastHeight) > 1) {
        revealFocusedField(scrollRef.current);
      }
      revealPending = false;
      lastHeight = viewport.height;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync);
    };
    const onFocusIn = () => {
      revealPending = true;
      schedule();
    };

    schedule();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      document.removeEventListener("focusin", onFocusIn);
      // Let the closing sheet slide out from the bottom edge as the keyboard
      // goes away, rather than from where the keyboard was.
      sheet?.style.removeProperty("--keyboard-inset");
      sheet?.style.removeProperty("--visible-height");
    };
  }, [open, sheetRef, scrollRef]);
}

type VaulDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: React.ReactNode;
  children: React.ReactNode;
  /**
   * Always open at the tallest the sheet may be, rather than as tall as its
   * content — for sheets whose content changes size (tabs), so they don't
   * jump around. Taller content still scrolls.
   */
  fullHeight?: boolean;
  /**
   * Added to the sheet's body, under the handle. It pads and scrolls its
   * content; content that scrolls itself (a list with a pinned header) can
   * turn both off here.
   */
  bodyClassName?: string;
  /**
   * Asked first when the device's Back is pressed: return true when that
   * stepped back within the sheet, which then stays open (see
   * useBackButtonClose).
   */
  onBack?: () => boolean;
};

export function VaulDrawer({
  open,
  onOpenChange,
  trigger,
  children,
  fullHeight = false,
  bodyClassName,
  onBack,
}: VaulDrawerProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useBackButtonClose(open, () => onOpenChange(false), onBack);
  useKeepAboveKeyboard(open, sheetRef, scrollRef);

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} repositionInputs={false}>
      {trigger && <Drawer.Trigger asChild>{trigger}</Drawer.Trigger>}
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Drawer.Content
          ref={sheetRef}
          // The height cap: 90% of the screen, or the part of it above the
          // on-screen keyboard, whichever is less. `fullHeight` makes the cap
          // the height too; keep the two expressions identical.
          className={cn(
            "fixed bottom-(--keyboard-inset,0px) left-0 right-0 z-50 mt-24 flex max-h-[min(90dvh,calc(var(--visible-height,100dvh)_-_1.5rem))] flex-col rounded-t-[10px] bg-background outline-none",
            fullHeight && "h-[min(90dvh,calc(var(--visible-height,100dvh)_-_1.5rem))]",
          )}
        >
          <Drawer.Handle className="mt-4 shrink-0 bg-muted" />
          {/* flex-1 + min-h-0 makes this the scroll boundary only once content
              exceeds the sheet's max height. While it fits, scrollTop stays 0 so
              vaul lets a drag anywhere on the body move the sheet (see its
              shouldDrag); tall content scrolls, and still drags from the top.

              While a text field in here has focus, the body is marked
              data-vaul-no-drag, so a swipe only scrolls the form; otherwise
              scrolling back up to a field the keyboard pushed out of view would
              drag the sheet closed. The handle, a tap on the backdrop and Back
              still close it. The attribute is set on the element, not kept in
              state, so a sheet closed mid-edit reopens draggable. */}
          <div
            ref={scrollRef}
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overscroll-contain p-4",
              bodyClassName,
            )}
            onFocus={(e) => {
              e.currentTarget.toggleAttribute("data-vaul-no-drag", isTextField(e.target));
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                e.currentTarget.removeAttribute("data-vaul-no-drag");
              }
            }}
          >
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
