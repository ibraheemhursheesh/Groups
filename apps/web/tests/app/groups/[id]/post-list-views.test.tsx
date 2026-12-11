import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { PostList } from "@/app/groups/[id]/post-list";
import type { RealtimeEvent } from "@groupss/shared/realtime";

const realtime = vi.hoisted(() => ({
  handler: null as ((event: RealtimeEvent) => void) | null,
}));

vi.mock("@/lib/api/browser", () => ({
  toggleLikePost: vi.fn(),
  votePoll: vi.fn(),
  recordPostViews: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/components/realtime-provider", () => ({
  useRealtimeEvents: (handler: (event: RealtimeEvent) => void) => {
    realtime.handler = handler;
  },
}));

beforeEach(() => {
  realtime.handler = null;
});

const pushViews = (counts: Record<string, number>, groupId = "group-1") =>
  act(() => realtime.handler!({ kind: "post-views", groupId, counts }));

/* The exact count, as the views slot gives it to screen readers. */
const viewsOf = (postContent: string) =>
  screen.getByText(postContent).closest("[data-post-id]")?.querySelector(".sr-only")
    ?.textContent;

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
    likeCount: 0,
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

describe("PostList views", () => {
  it("shows a large count shortened, and the exact one to screen readers", () => {
    renderList([post({ viewCount: 1234 })]);

    expect(screen.getByText("1.2K")).toBeTruthy();
    expect(screen.getByText("1,234 views")).toBeTruthy();
    expect(screen.getByTitle("1,234 views")).toBeTruthy();
  });

  it("shows the icon without a number while no one has seen the post", () => {
    renderList([post({ viewCount: 0 })]);

    const views = screen.getByTitle("0 views");
    expect(views.querySelector("svg")).toBeTruthy();
    expect(views.textContent).toBe("0 views");
  });

  it("updates the count live from the group's events", () => {
    renderList([
      post({ id: "post-1", content: "First", viewCount: 4 }),
      post({ id: "post-2", content: "Second", viewCount: 10 }),
    ]);

    pushViews({ "post-1": 5 });

    expect(viewsOf("First")).toBe("5 views");
    expect(viewsOf("Second")).toBe("10 views");
  });

  it("never winds a count back for a total that arrives late", () => {
    renderList([post({ content: "Only", viewCount: 4 })]);

    pushViews({ "post-1": 8 });
    pushViews({ "post-1": 7 });
    pushViews({ "post-1": 2 });

    expect(viewsOf("Only")).toBe("8 views");
  });

  it("ignores another group's event, even for the same post id", () => {
    renderList([post({ content: "Only", viewCount: 4 })]);

    pushViews({ "post-1": 50 }, "group-2");

    expect(viewsOf("Only")).toBe("4 views");
  });

  it("marks each post's card with its id, for the view tracking", () => {
    renderList([post({ id: "post-7", content: "Seventh" })]);

    const card = screen.getByText("Seventh").closest("[data-post-id]");
    expect(card?.getAttribute("data-post-id")).toBe("post-7");
  });
});
