import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { LikeButton } from "@/components/like-button";
import { AnimatedCount } from "@/components/animated-count";

function Harness({ initialLiked = false, initialCount = 0, onToggle = () => {} }) {
  const [liked, setLiked] = useState(initialLiked);
  const [count, setCount] = useState(initialCount);
  return (
    <LikeButton
      liked={liked}
      count={count}
      onToggle={() => {
        onToggle();
        setLiked(!liked);
        setCount(liked ? count - 1 : count + 1);
      }}
    />
  );
}

describe("LikeButton", () => {
  it("labels the button with the action and the count", () => {
    render(<LikeButton liked={false} count={3} onToggle={() => {}} />);
    const button = screen.getByRole("button", { name: "Like (3 likes)" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.textContent).toBe("3");
  });

  it("hides the count when nobody has liked the post", () => {
    render(<LikeButton liked={false} count={0} onToggle={() => {}} />);
    expect(screen.getByRole("button").textContent).toBe("");
  });

  it("toggles between like and unlike, showing the new count", () => {
    const onToggle = vi.fn();
    render(<Harness initialCount={1} onToggle={onToggle} />);

    fireEvent.click(screen.getByRole("button", { name: "Like (1 like)" }));
    const liked = screen.getByRole("button", { name: "Unlike (2 likes)" });
    expect(liked.getAttribute("aria-pressed")).toBe("true");
    expect(liked.textContent).toBe("2");

    fireEvent.click(liked);
    expect(screen.getByRole("button", { name: "Like (1 like)" }).textContent).toBe("1");
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it("can leave the count to be shown elsewhere", () => {
    render(<LikeButton liked count={5} onToggle={() => {}} showCount={false} />);
    const button = screen.getByRole("button", { name: "Unlike (5 likes)" });
    expect(button.textContent).toBe("");
  });
});

describe("AnimatedCount", () => {
  it("shows the value through the render function", () => {
    render(
      <AnimatedCount value={2} rollKey={0} render={(n) => `${n} ${n === 1 ? "like" : "likes"}`} />,
    );
    expect(screen.getByText("2 likes")).toBeTruthy();
  });

  it("renders nothing for 0", () => {
    const { container } = render(<AnimatedCount value={0} rollKey={0} />);
    expect(container.innerHTML).toBe("");
  });

  it("updates to a new value whether or not the change rolls", () => {
    const { rerender } = render(<AnimatedCount value={1} rollKey={0} />);
    rerender(<AnimatedCount value={2} rollKey={0} />); // a live count from someone else
    expect(screen.getByText("2")).toBeTruthy();
    rerender(<AnimatedCount value={1} rollKey={123} />); // the user's own unlike
    expect(screen.getByText("1")).toBeTruthy();
    expect(screen.queryByText("2")).toBeNull(); // no animation in jsdom, so no leftover
  });
});
