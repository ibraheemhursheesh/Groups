import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { useBackButtonClose } from "@/components/ui/vaul-drawer";

function Sheet({
  open,
  onClose,
  onBack,
}: {
  open: boolean;
  onClose: () => void;
  onBack?: () => boolean;
}) {
  useBackButtonClose(open, onClose, onBack);
  return null;
}

const depth = () => window.history.state?.__drawerDepth ?? 0;

afterEach(async () => {
  // Unmounting pops whatever entries are left; let that land before the next
  // test, which shares this window's history.
  cleanup();
  await waitFor(() => expect(depth()).toBe(0));
});

describe("useBackButtonClose", () => {
  it("adds an entry while open and takes it back off when closed otherwise", async () => {
    const onClose = vi.fn();
    const { rerender } = render(<Sheet open onClose={onClose} />);
    expect(depth()).toBe(1);

    rerender(<Sheet open={false} onClose={onClose} />);

    await waitFor(() => expect(depth()).toBe(0));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Back", async () => {
    const onClose = vi.fn();
    render(<Sheet open onClose={onClose} />);

    window.history.back();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("closes only the sheet opened last on Back", async () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    const { rerender } = render(
      <>
        <Sheet open onClose={closeOuter} />
        <Sheet open={false} onClose={closeInner} />
      </>,
    );
    rerender(
      <>
        <Sheet open onClose={closeOuter} />
        <Sheet open onClose={closeInner} />
      </>,
    );
    expect(depth()).toBe(2);

    window.history.back();

    await waitFor(() => expect(closeInner).toHaveBeenCalledTimes(1));
    expect(closeOuter).not.toHaveBeenCalled();
  });

  it("leaves the outer sheet open when the inner one is closed otherwise", async () => {
    const closeOuter = vi.fn();
    const { rerender } = render(
      <>
        <Sheet open onClose={closeOuter} />
        <Sheet open={false} onClose={() => {}} />
      </>,
    );
    rerender(
      <>
        <Sheet open onClose={closeOuter} />
        <Sheet open onClose={() => {}} />
      </>,
    );

    // Say, a menu item was chosen: the menu pops its own entry, and that
    // must not read as Back to the sheet it was opened from.
    rerender(
      <>
        <Sheet open onClose={closeOuter} />
        <Sheet open={false} onClose={() => {}} />
      </>,
    );

    await waitFor(() => expect(depth()).toBe(1));
    expect(closeOuter).not.toHaveBeenCalled();
  });

  it("stays open when onBack stepped back within it, and catches the next Back too", async () => {
    const onClose = vi.fn();
    const onBack = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    render(<Sheet open onClose={onClose} onBack={onBack} />);

    window.history.back();
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect(depth()).toBe(1);

    window.history.back();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});
