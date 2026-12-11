import { render, screen, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { PostList } from "@/app/groups/[id]/post-list";
import type { RealtimeEvent } from "@groupss/shared/realtime";

const mocks = vi.hoisted(() => ({
  toggleLikePost: vi.fn(),
  votePoll: vi.fn(),
  handlers: [] as Array<(event: RealtimeEvent) => void>,
}));

vi.mock("@/lib/api/browser", () => ({
  toggleLikePost: mocks.toggleLikePost,
  votePoll: mocks.votePoll,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/components/realtime-provider", () => ({
  useRealtimeEvents: (handler: (event: RealtimeEvent) => void) => {
    mocks.handlers[0] = handler;
  },
}));

type Post = ComponentProps<typeof PostList>["posts"][number];

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: "post-1",
    userId: "author-1",
    userName: "Ada Lovelace",
    userHandle: "ada",
    userImage: null,
    content: "Shipping the new feed today",
    images: [],
    videos: [],
    linkPreview: null,
    poll: null,
    likeCount: 4,
    hasLiked: false,
    commentCount: 0,
    viewCount: 0,
    originalPostId: null,
    origContent: null,
    origImages: null,
    origVideos: null,
    origUserName: null,
    origUserImage: null,
    origCreatedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function renderList(posts: Post[]) {
  return render(
    <PostList
      posts={posts}
      currentUserId="viewer-1"
      canModerate={false}
      groupId="group-1"
      onDelete={vi.fn()}
      onEdit={vi.fn()}
      onShare={vi.fn()}
    />,
  );
}

const pushLike = (overrides: Partial<Extract<RealtimeEvent, { kind: "post-like" }>> = {}) =>
  act(() => {
    for (const handler of mocks.handlers) {
      handler({
        kind: "post-like",
        postId: "post-1",
        groupId: "group-1",
        likeCount: 5,
        actorId: "someone-else",
        ...overrides,
      });
    }
  });

/* The like button is the only one carrying the count as its text. */
const likeCountOf = (postContent: string) => {
  const card = screen.getByText(postContent).closest("div[data-index]");
  return card?.querySelector("button[aria-pressed]")?.textContent ?? null;
};


const heart = () => document.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
const click = () =>
  act(() => {
    heart().click();
  });
/* Lets queued requests start and settled answers land. */
const flush = () => act(async () => {});

/** A toggle request the test answers by hand. */
function deferred() {
  let resolve!: (value: { liked: boolean; likeCount: number }) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<{ liked: boolean; likeCount: number }>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mocks.handlers = [];
  mocks.toggleLikePost.mockReset().mockResolvedValue({ liked: true, likeCount: 5 });
});

describe("PostList realtime like counts", () => {
  it("shows the server count on a post someone else just liked", () => {
    renderList([post()]);
    expect(screen.getByText("4")).toBeTruthy();

    pushLike({ likeCount: 5 });

    expect(screen.getByText("5")).toBeTruthy();
    expect(screen.queryByText("4")).toBeNull();
  });

  /* The event carries an authoritative total, so a client that missed one
     still lands on the right number from the next event. */
  it("takes the event's total rather than incrementing", () => {
    renderList([post({ likeCount: 4 })]);

    pushLike({ likeCount: 11 });

    expect(screen.getByText("11")).toBeTruthy();
  });

  it("only touches the post the event names", () => {
    renderList([
      post({ id: "post-1", content: "First post", likeCount: 4 }),
      post({ id: "post-2", content: "Second post", likeCount: 9 }),
    ]);

    pushLike({ postId: "post-1", likeCount: 5 });

    expect(likeCountOf("First post")).toBe("5");
    expect(likeCountOf("Second post")).toBe("9");
  });

  it("ignores an event for a post that is not on screen", () => {
    renderList([post({ likeCount: 4 })]);

    pushLike({ postId: "post-elsewhere", likeCount: 99 });

    expect(screen.getByText("4")).toBeTruthy();
    expect(screen.queryByText("99")).toBeNull();
  });

  /* Whether *this* viewer liked the post is personal — another person's like
     must not flip their heart on. */
  it("leaves the viewer's own liked state alone", () => {
    const { container } = renderList([post({ hasLiked: false, likeCount: 4 })]);

    pushLike({ likeCount: 5 });

    expect(container.querySelector(".fill-red-500")).toBeNull();
  });

  it("keeps the viewer's like showing after a remote update", () => {
    const { container } = renderList([post({ hasLiked: true, likeCount: 4 })]);

    pushLike({ likeCount: 5 });

    expect(container.querySelector(".fill-red-500")).toBeTruthy();
    expect(screen.getByText("5")).toBeTruthy();
  });

  it("reconciles an optimistic click with the count the server reports", async () => {
    // Someone else got in first, so the real total is higher.
    mocks.toggleLikePost.mockResolvedValue({ liked: true, likeCount: 6 });
    renderList([post({ likeCount: 4 })]);

    click();
    // Optimistic: the click alone bumps it.
    expect(heart().textContent).toBe("5");

    await flush();
    expect(heart().textContent).toBe("6");
    expect(heart().getAttribute("aria-pressed")).toBe("true");
  });
});

describe("PostList comment counts", () => {
  it("shows how many comments a post has beside the comment icon", () => {
    renderList([post({ commentCount: 2 })]);
    const comments = screen.getByRole("button", { name: "Comments (2)" });
    expect(comments.textContent).toBe("2");
  });

  it("shows no number when nobody has commented", () => {
    renderList([post({ commentCount: 0 })]);
    expect(screen.getByRole("button", { name: "Comments (0)" }).textContent).toBe("");
  });
});

describe("PostList like clicks in quick succession", () => {
  /* Like then unlike before the server answers: the broadcasts of both clicks
     land afterwards, and applying them made the count bounce 4 → 5 → 4 → 5 → 4. */
  it("ignores the viewer's own late broadcasts while clicks are in flight", async () => {
    const first = deferred();
    const second = deferred();
    mocks.toggleLikePost.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderList([post({ likeCount: 4 })]);

    click();
    click();
    expect(heart().textContent).toBe("4");

    pushLike({ likeCount: 5, actorId: "viewer-1" }); // the first click, coming back
    expect(heart().textContent).toBe("4");

    await act(async () => first.resolve({ liked: true, likeCount: 5 }));
    expect(heart().textContent).toBe("4");

    pushLike({ likeCount: 4, actorId: "viewer-1" });
    await act(async () => second.resolve({ liked: false, likeCount: 4 }));
    expect(heart().textContent).toBe("4");
    expect(heart().getAttribute("aria-pressed")).toBe("false");
  });

  /* One at a time, so answers come back in the order the server applied them
     and the last one is the current state. */
  it("sends a post's toggles one at a time", async () => {
    const first = deferred();
    mocks.toggleLikePost
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ liked: false, likeCount: 4 });
    renderList([post({ likeCount: 4 })]);

    click();
    click();
    await flush();
    expect(mocks.toggleLikePost).toHaveBeenCalledTimes(1);

    await act(async () => first.resolve({ liked: true, likeCount: 5 }));
    await flush();
    expect(mocks.toggleLikePost).toHaveBeenCalledTimes(2);
  });

  it("takes likes from other people from the last answer", async () => {
    const first = deferred();
    mocks.toggleLikePost.mockReturnValueOnce(first.promise);
    renderList([post({ likeCount: 4 })]);

    click();
    pushLike({ likeCount: 6, actorId: "someone-else" }); // arrives mid-flight
    expect(heart().textContent).toBe("5");

    // The answer already counts the other person's like.
    await act(async () => first.resolve({ liked: true, likeCount: 7 }));
    expect(heart().textContent).toBe("7");
  });

  it("applies broadcasts again once every click is answered", async () => {
    mocks.toggleLikePost.mockResolvedValue({ liked: true, likeCount: 5 });
    renderList([post({ likeCount: 4 })]);

    click();
    await flush();
    pushLike({ likeCount: 8, actorId: "someone-else" });

    expect(heart().textContent).toBe("8");
  });

  it("undoes a click whose request fails", async () => {
    mocks.toggleLikePost.mockRejectedValue(new Error("offline"));
    renderList([post({ likeCount: 4 })]);

    click();
    expect(heart().textContent).toBe("5");

    await flush();
    expect(heart().textContent).toBe("4");
    expect(heart().getAttribute("aria-pressed")).toBe("false");
  });
});
