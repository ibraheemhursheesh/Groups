import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedPost, PostPageData } from "@groupss/shared/api-types";
import { GroupSearch } from "@/app/groups/[id]/group-search";
import { GroupFeedBridge, useOnFeedChange } from "@/app/groups/[id]/group-feed-bridge";
import type { FeedChange } from "@/app/groups/[id]/group-feed-bridge";

const api = vi.hoisted(() => ({
  searchGroupPosts: vi.fn(),
  getPostPage: vi.fn(),
  sharePost: vi.fn(),
  deletePost: vi.fn(),
  editPost: vi.fn(),
  toggleLikePost: vi.fn(),
  votePoll: vi.fn(),
  recordPostViews: vi.fn(),
  createComment: vi.fn(),
  deleteComment: vi.fn(),
  getReplies: vi.fn(),
  toggleLikeComment: vi.fn(),
  updateComment: vi.fn(),
}));
vi.mock("@/lib/api/browser", () => api);

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/groups/group-1",
}));

vi.mock("@/components/realtime-provider", () => ({
  useRealtimeEvents: () => {},
}));

// The results scroll inside the dialog, and the list draws only the rows that
// fit the box it scrolls in, which it measures by offsetHeight: jsdom lays
// nothing out, so every box is given room for a few rows.
const offsetHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetHeight",
)!;
const offsetWidth = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetWidth",
)!;

beforeEach(() => {
  vi.clearAllMocks();
  api.recordPostViews.mockResolvedValue(undefined);
  api.sharePost.mockResolvedValue("share-1");
  // jsdom defaults to 1024px, so the search opens as a dialog.
  window.innerWidth = 1024;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 800,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 600,
  });
});

afterEach(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", offsetHeight);
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", offsetWidth);
});

function post(overrides: Partial<FeedPost> = {}): FeedPost {
  return {
    id: "post-1",
    userId: "author-1",
    userName: "Ada Lovelace",
    userHandle: "ada",
    userImage: null,
    content: "Notes from the book club",
    images: [],
    videos: [],
    linkPreview: null,
    poll: null,
    createdAt: new Date(),
    approvedAt: new Date(),
    originalPostId: null,
    likeCount: 0,
    hasLiked: false,
    commentCount: 0,
    viewCount: 0,
    origContent: null,
    origImages: null,
    origVideos: null,
    origUserName: null,
    origUserImage: null,
    origCreatedAt: null,
    pickedForPreview: false,
    ...overrides,
  };
}

function postPage(feedPost: FeedPost): PostPageData {
  return {
    post: { ...feedPost, groupId: "group-1" },
    comments: [],
    currentUser: { id: "viewer-1", name: "Viewer", handle: "viewer", image: null },
  };
}

function renderSearch(onFeedChange: (change: FeedChange) => void = () => {}) {
  function FeedProbe() {
    useOnFeedChange(onFeedChange);
    return null;
  }
  render(
    <GroupFeedBridge>
      <GroupSearch
        groupId="group-1"
        currentUserId="viewer-1"
        canModerate={false}
        viewOnly={false}
      />
      <FeedProbe />
    </GroupFeedBridge>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Search posts" }));
  return screen.getByRole("dialog");
}

/** Opens the result showing `text`; resolves to the post's view once loaded. */
async function openResult(dialog: HTMLElement, text: string) {
  fireEvent.click(within(dialog).getByText(text));
  await waitFor(() =>
    expect(within(dialog).queryByText("Loading post…")).toBeNull(),
  );
  const heading = within(dialog).getByRole("heading", { name: "Post" });
  // The view is what covers the results.
  return heading.closest(".absolute") as HTMLElement;
}

async function search(dialog: HTMLElement, text: string) {
  fireEvent.change(within(dialog).getByRole("searchbox"), {
    target: { value: text },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Search" }));
  await waitFor(() =>
    expect(within(dialog).queryByText("Searching…")).toBeNull(),
  );
}

describe("GroupSearch", () => {
  it("searches when submitted, not while typing", async () => {
    api.searchGroupPosts.mockResolvedValue({ posts: [post()], nextCursor: null });
    const dialog = renderSearch();

    fireEvent.change(within(dialog).getByRole("searchbox"), {
      target: { value: "  book club " },
    });
    expect(api.searchGroupPosts).not.toHaveBeenCalled();

    fireEvent.submit(within(dialog).getByRole("search"));

    expect(api.searchGroupPosts).toHaveBeenCalledWith("group-1", "book club");
    expect(await within(dialog).findByText("Notes from the book club")).toBeTruthy();
  });

  it("can't be submitted empty", () => {
    const dialog = renderSearch();

    fireEvent.change(within(dialog).getByRole("searchbox"), {
      target: { value: "   " },
    });

    expect(
      within(dialog).getByRole<HTMLButtonElement>("button", { name: "Search" })
        .disabled,
    ).toBe(true);
    fireEvent.submit(within(dialog).getByRole("search"));
    expect(api.searchGroupPosts).not.toHaveBeenCalled();
  });

  it("says when nothing matches", async () => {
    api.searchGroupPosts.mockResolvedValue({ posts: [], nextCursor: null });
    const dialog = renderSearch();

    await search(dialog, "zebra");

    expect(within(dialog).getByText(/No posts match/).textContent).toBe(
      "No posts match “zebra”.",
    );
  });

  it("offers to try again when the search fails", async () => {
    api.searchGroupPosts
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ posts: [post()], nextCursor: null });
    const dialog = renderSearch();

    await search(dialog, "book");
    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));

    expect(await within(dialog).findByText("Notes from the book club")).toBeTruthy();
    expect(api.searchGroupPosts).toHaveBeenLastCalledWith("group-1", "book");
  });

  it("opens a result in place of the results, and goes back to them", async () => {
    const found = post();
    api.searchGroupPosts.mockResolvedValue({ posts: [found], nextCursor: null });
    api.getPostPage.mockResolvedValue(postPage(found));
    const dialog = renderSearch();
    await search(dialog, "book");

    const postView = await openResult(dialog, "Notes from the book club");

    expect(api.getPostPage).toHaveBeenCalledWith("post-1");
    expect(router.push).not.toHaveBeenCalled();
    expect(within(postView).getByText("Notes from the book club")).toBeTruthy();
    // The results are still there underneath, out of reach until back.
    expect(within(dialog).getByRole("search").closest("[inert]")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));

    expect(within(dialog).queryByRole("heading", { name: "Post" })).toBeNull();
    expect(within(dialog).getByRole("search").closest("[inert]")).toBeNull();
    expect(within(dialog).getByText("Notes from the book club")).toBeTruthy();
  });

  it("opens a result from its comment button too", async () => {
    const found = post({ commentCount: 2 });
    api.searchGroupPosts.mockResolvedValue({ posts: [found], nextCursor: null });
    api.getPostPage.mockResolvedValue(postPage(found));
    const dialog = renderSearch();
    await search(dialog, "book");

    fireEvent.click(within(dialog).getByRole("button", { name: "Comments (2)" }));

    expect(api.getPostPage).toHaveBeenCalledWith("post-1");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("goes back to the results on Escape before it closes", async () => {
    const found = post();
    api.searchGroupPosts.mockResolvedValue({ posts: [found], nextCursor: null });
    api.getPostPage.mockResolvedValue(postPage(found));
    const dialog = renderSearch();
    await search(dialog, "book");
    await openResult(dialog, "Notes from the book club");

    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(within(dialog).queryByRole("heading", { name: "Post" })).toBeNull();

    fireEvent.keyDown(dialog, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("brings a like made on the post back to its row", async () => {
    const found = post({ likeCount: 3 });
    api.searchGroupPosts.mockResolvedValue({ posts: [found], nextCursor: null });
    api.getPostPage.mockResolvedValue(postPage(found));
    api.toggleLikePost.mockResolvedValue({ liked: true, likeCount: 4 });
    const dialog = renderSearch();
    await search(dialog, "book");
    const postView = await openResult(dialog, "Notes from the book club");

    await act(async () => {
      fireEvent.click(within(postView).getByRole("button", { name: /like/i }));
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));

    const row = within(dialog)
      .getByText("Notes from the book club")
      .closest("[data-post-id]") as HTMLElement;
    expect(within(row).getByText("4")).toBeTruthy();
  });

  it("tells the feed about a share made from the results", async () => {
    const changes: FeedChange[] = [];
    api.searchGroupPosts.mockResolvedValue({ posts: [post()], nextCursor: null });
    const dialog = renderSearch((change) => changes.push(change));
    await search(dialog, "book");

    const row = within(dialog)
      .getByText("Notes from the book club")
      .closest("[data-post-id]") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Share" }));
    const shareDialog = screen
      .getAllByRole("dialog")
      .find((d) => d !== dialog) as HTMLElement;
    fireEvent.click(within(shareDialog).getByRole("button", { name: "Share" }));

    expect(api.sharePost).toHaveBeenCalledTimes(1);
    const formData = api.sharePost.mock.calls[0][0] as FormData;
    expect(formData.get("originalPostId")).toBe("post-1");
    expect(changes).toEqual([{ kind: "post-shared", formData }]);
  });
});
