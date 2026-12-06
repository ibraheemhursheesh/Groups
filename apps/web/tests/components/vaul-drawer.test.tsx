import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { VaulDrawer } from "@/components/ui/vaul-drawer";

/**
 * jsdom has no on-screen keyboard and no `visualViewport`, so a stand-in plays
 * the browser's part: the keyboard opening is the visible height shrinking,
 * and the browser panning to the focused field is `offsetTop` growing.
 */
class FakeViewport extends EventTarget {
  height = 800;
  offsetTop = 0;

  show(height: number, offsetTop = 0) {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event("resize"));
  }
}

let viewport: FakeViewport;
const originalInnerHeight = window.innerHeight;

beforeEach(() => {
  viewport = new FakeViewport();
  Object.defineProperty(window, "visualViewport", {
    configurable: true,
    value: viewport,
  });
  window.innerHeight = 800;
});

afterEach(() => {
  Object.defineProperty(window, "visualViewport", {
    configurable: true,
    value: undefined,
  });
  window.innerHeight = originalInnerHeight;
});

function renderDrawer() {
  render(
    <VaulDrawer open onOpenChange={() => {}}>
      <input aria-label="Name" />
      <button type="button">Save</button>
    </VaulDrawer>,
  );
  const sheet = document.querySelector<HTMLElement>("[data-vaul-drawer]")!;
  const input = screen.getByLabelText<HTMLInputElement>("Name");
  // The children render straight into the sheet's scroll area.
  const body = input.parentElement!;
  return { sheet, body, input };
}

const keyboardInset = (sheet: HTMLElement) =>
  sheet.style.getPropertyValue("--keyboard-inset");

describe("VaulDrawer on-screen keyboard", () => {
  it("lifts the sheet above the keyboard and fits it to the visible height", async () => {
    const { sheet } = renderDrawer();

    viewport.show(450);

    await waitFor(() => expect(keyboardInset(sheet)).toBe("350px"));
    expect(sheet.style.getPropertyValue("--visible-height")).toBe("450px");
  });

  it("follows the visible area when the browser pans the page to the field", async () => {
    const { sheet } = renderDrawer();

    // 800 tall page, 450 visible, scrolled down 100: 250 hidden below.
    viewport.show(450, 100);

    await waitFor(() => expect(keyboardInset(sheet)).toBe("250px"));
  });

  it("drops the inset when the keyboard closes", async () => {
    const { sheet } = renderDrawer();

    viewport.show(450);
    await waitFor(() => expect(keyboardInset(sheet)).toBe("350px"));

    viewport.show(800);
    await waitFor(() => expect(keyboardInset(sheet)).toBe("0px"));
  });

  it("stops swipes on the form from dragging the sheet while a field is focused", () => {
    const { body, input } = renderDrawer();
    expect(body.hasAttribute("data-vaul-no-drag")).toBe(false);

    fireEvent.focus(input);
    expect(body.hasAttribute("data-vaul-no-drag")).toBe(true);

    fireEvent.blur(input, { relatedTarget: null });
    expect(body.hasAttribute("data-vaul-no-drag")).toBe(false);
  });

  it("keeps the sheet draggable when focus moves to a button", () => {
    const { body, input } = renderDrawer();
    const save = screen.getByRole("button", { name: "Save" });

    fireEvent.focus(input);
    fireEvent.blur(input, { relatedTarget: save });
    fireEvent.focus(save);

    expect(body.hasAttribute("data-vaul-no-drag")).toBe(false);
  });

  it("scrolls the focused field back into view once the keyboard shrinks the sheet", async () => {
    const { body, input } = renderDrawer();

    // Lay out by hand: the sheet's scroll area spans 100–400 and the field sits
    // at 500–540, below it, as when the keyboard has just cut the sheet down.
    let scrollTop = 0;
    Object.defineProperty(body, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    body.getBoundingClientRect = () => ({ top: 100, bottom: 400 }) as DOMRect;
    input.getBoundingClientRect = () =>
      ({ top: 500 - scrollTop, bottom: 540 - scrollTop }) as DOMRect;

    input.focus();
    viewport.show(450);

    // Bottom edge lands 16px above the scroll area's bottom edge (540 - 384).
    await waitFor(() => expect(scrollTop).toBe(156));
  });
});
