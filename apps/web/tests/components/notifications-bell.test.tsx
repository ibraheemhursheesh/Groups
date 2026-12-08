import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationsBell } from "@/components/notifications-bell";
import { NotificationsProvider } from "@/app/lib/use-notifications";
import type {
  NotificationFeed,
  NotificationItem,
} from "@groupss/shared/api-types";
import type { RealtimeEvent } from "@groupss/shared/realtime";

const mocks = vi.hoisted(() => ({
  session: { data: { user: { id: "author-1" } } } as {
    data: { user: { id: string } } | null;
  },
  getNotifications: vi.fn(),
  markNotificationsRead: vi.fn(),
  acknowledgeNotification: vi.fn(),
  // Captures whatever handler the feed registers so a test can push an event
  // through it without standing up a real connection.
  handlers: [] as Array<(event: RealtimeEvent) => void>,
}));

vi.mock("@/app/lib/auth-client", () => ({
  useSession: () => mocks.session,
}));

vi.mock("@/lib/api/browser", () => ({
  getNotifications: mocks.getNotifications,
  markNotificationsRead: mocks.markNotificationsRead,
  acknowledgeNotification: mocks.acknowledgeNotification,
}));

vi.mock("@/components/realtime-provider", () => ({
  useRealtimeEvents: (handler: (event: RealtimeEvent) => void) => {
    mocks.handlers[0] = handler;
  },
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    onClick,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: (event: React.MouseEvent) => void;
  }) => (
    <a
      href={href}
      {...rest}
      // jsdom can't navigate; keep the click to what the app hooks onto it.
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
      }}
    >
      {children}
    </a>
  ),
}));

const pushEvent = (event: RealtimeEvent) => {
  for (const handler of mocks.handlers) handler(event);
};

function aggregatedLike(
  overrides: Partial<NotificationItem> = {},
): NotificationItem {
  return {
    id: "notification-1",
    type: "post_like",
    text: "Person B, Person C and 3 others liked your post",
    postId: "post-1",
    groupId: "group-1",
    postPreview: "Shipping the new feed today",
    commentId: null,
    commentParentId: null,
    actorNames: ["Person B", "Person C"],
    actorImages: [null, null],
    actorCount: 5,
    acknowledged: false,
    updatedAt: new Date("2024-03-01T10:00:00.000Z"),
    ...overrides,
  };
}

const feed = (
  items: NotificationItem[],
  unreadCount = items.length,
): NotificationFeed => ({ items, unreadCount });

const renderBell = () =>
  render(
    <NotificationsProvider>
      <NotificationsBell />
    </NotificationsProvider>,
  );

/* Radix opens its menu on pointerdown, not click. */
const openMenu = () => {
  const trigger = screen.getByRole("button");
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
};

beforeEach(() => {
  mocks.session = { data: { user: { id: "author-1" } } };
  mocks.handlers = [];
  mocks.getNotifications.mockReset().mockResolvedValue(feed([]));
  mocks.markNotificationsRead.mockReset().mockResolvedValue(undefined);
  mocks.acknowledgeNotification.mockReset().mockResolvedValue(undefined);
});

describe("NotificationsBell", () => {
  it("renders nothing when signed out and never touches the server", () => {
    mocks.session = { data: null };

    const { container } = renderBell();

    expect(container.firstChild).toBeNull();
    expect(mocks.getNotifications).not.toHaveBeenCalled();
  });

  it("shows the unread count on the badge", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));

    renderBell();

    expect(await screen.findByText("1")).toBeTruthy();
  });

  it("caps the badge at 9+", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 42));

    renderBell();

    expect(await screen.findByText("9+")).toBeTruthy();
  });

  it("shows no badge when everything has been seen", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 0));

    renderBell();

    await waitFor(() => expect(mocks.getNotifications).toHaveBeenCalled());
    expect(screen.queryByText("0")).toBeNull();
  });

  /* The whole point of the feature: five people liking one post while the
     author was away is one row, not five. */
  it("lists five likes on a post as a single aggregated row", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));

    renderBell();
    await screen.findByText("1");
    openMenu();

    const rows = await screen.findAllByRole("menuitem");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain(
      "Person B, Person C and 3 others liked your post",
    );
  });

  it("bolds the actors' names and quotes the preview", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));

    renderBell();
    await screen.findByText("1");
    openMenu();

    const row = await screen.findByRole("menuitem");
    const bold = Array.from(row.querySelectorAll("strong")).map(
      (el) => el.textContent,
    );
    expect(bold).toEqual(["Person B", "Person C"]);
    expect(row.textContent).toContain('"Shipping the new feed today"');
  });

  it("links a row to the post it is about", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));

    renderBell();
    await screen.findByText("1");
    openMenu();

    const link = await screen.findByRole("menuitem");
    expect(link.getAttribute("href")).toBe("/groups/group-1/post/post-1");
  });

  it("links a comment notification to the newest comment", async () => {
    mocks.getNotifications.mockResolvedValue(
      feed(
        [
          aggregatedLike({
            type: "post_comment",
            text: "Person B commented on your post",
            commentId: "comment-9",
          }),
        ],
        1,
      ),
    );

    renderBell();
    await screen.findByText("1");
    openMenu();

    const link = await screen.findByRole("menuitem");
    expect(link.getAttribute("href")).toBe(
      "/groups/group-1/post/post-1?comment=comment-9",
    );
  });

  it("names the thread when the newest comment is a reply", async () => {
    mocks.getNotifications.mockResolvedValue(
      feed(
        [
          aggregatedLike({
            type: "post_comment",
            text: "Person B commented on your post",
            commentId: "reply-3",
            commentParentId: "comment-1",
          }),
        ],
        1,
      ),
    );

    renderBell();
    await screen.findByText("1");
    openMenu();

    const link = await screen.findByRole("menuitem");
    expect(link.getAttribute("href")).toBe(
      "/groups/group-1/post/post-1?comment=reply-3&thread=comment-1",
    );
  });

  it("shows a preview of the post that was liked", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));

    renderBell();
    await screen.findByText("1");
    openMenu();

    expect(await screen.findByText(/"Shipping the new feed today"/)).toBeTruthy();
  });

  it("says so when there is nothing to show", async () => {
    renderBell();
    await waitFor(() => expect(mocks.getNotifications).toHaveBeenCalled());

    openMenu();

    expect(await screen.findByText("Nothing yet.")).toBeTruthy();
  });

  /* The badge goes the moment the panel opens — not when the server, or the
     realtime echo of it, gets round to agreeing. */
  it("clears the badge as soon as the panel opens", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));
    // Never settles, so only the bell's own update can clear the badge.
    mocks.markNotificationsRead.mockReturnValue(new Promise(() => {}));

    renderBell();
    await screen.findByText("1");
    openMenu();

    expect(screen.queryByText("1")).toBeNull();
    expect(mocks.markNotificationsRead).toHaveBeenCalledTimes(1);
  });

  /* Seen and acknowledged are different things: opening the panel clears the
     badge, but every row stays new until it is clicked. */
  it("keeps a seen row marked new until it is clicked", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));
    mocks.markNotificationsRead.mockImplementation(async () => {
      mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 0));
    });

    renderBell();
    await screen.findByText("1");
    openMenu();

    await waitFor(() =>
      expect(mocks.getNotifications).toHaveBeenCalledTimes(2),
    );
    const row = await screen.findByRole("menuitem");
    expect(row.className).toContain("bg-accent/50");
    expect(screen.getByText("New")).toBeTruthy();
    expect(mocks.acknowledgeNotification).not.toHaveBeenCalled();
  });

  it("acknowledges a row when it is clicked", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));
    mocks.markNotificationsRead.mockImplementation(async () => {
      mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 0));
    });
    mocks.acknowledgeNotification.mockImplementation(async () => {
      mocks.getNotifications.mockResolvedValue(
        feed([aggregatedLike({ acknowledged: true })], 0),
      );
    });

    renderBell();
    await screen.findByText("1");
    openMenu();
    fireEvent.click(await screen.findByRole("menuitem"));

    expect(mocks.acknowledgeNotification).toHaveBeenCalledWith(
      "notification-1",
    );
    openMenu();
    const row = await screen.findByRole("menuitem");
    expect(row.className).not.toContain("bg-accent/50");
    expect(screen.queryByText("New")).toBeNull();
  });

  it("shows an acknowledged row without the new mark", async () => {
    mocks.getNotifications.mockResolvedValue(
      feed([aggregatedLike({ acknowledged: true })], 0),
    );

    renderBell();
    await waitFor(() => expect(mocks.getNotifications).toHaveBeenCalled());
    openMenu();

    const row = await screen.findByRole("menuitem");
    expect(row.className).not.toContain("bg-accent/50");
    expect(screen.queryByText("New")).toBeNull();
  });

  it("does not acknowledge a row twice", async () => {
    mocks.getNotifications.mockResolvedValue(
      feed([aggregatedLike({ acknowledged: true })], 0),
    );

    renderBell();
    await waitFor(() => expect(mocks.getNotifications).toHaveBeenCalled());
    openMenu();
    fireEvent.click(await screen.findByRole("menuitem"));

    expect(mocks.acknowledgeNotification).not.toHaveBeenCalled();
  });

  it("does not mark seen when there is nothing unseen", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 0));

    renderBell();
    await waitFor(() => expect(mocks.getNotifications).toHaveBeenCalled());
    openMenu();

    await screen.findByRole("menuitem");
    expect(mocks.markNotificationsRead).not.toHaveBeenCalled();
  });

  /* A read that set off before the panel opened answers with the old count;
     letting it land would put the badge straight back. */
  it("ignores a feed read that was already in flight when the panel opened", async () => {
    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));
    renderBell();
    await screen.findByText("1");

    let answerStaleRead!: (feed: NotificationFeed) => void;
    mocks.getNotifications.mockReturnValueOnce(
      new Promise<NotificationFeed>((resolve) => {
        answerStaleRead = resolve;
      }),
    );
    pushEvent({ kind: "notifications-changed" });
    mocks.markNotificationsRead.mockReturnValue(new Promise(() => {}));
    openMenu();

    await act(async () => {
      answerStaleRead(feed([aggregatedLike()], 1));
    });

    expect(screen.queryByText("1")).toBeNull();
    expect(screen.getByText(/"Shipping the new feed today"/)).toBeTruthy();
  });

  /* The push carries no content, so the bell has to go and re-read the feed
     through the authenticated action. */
  it("re-reads the feed when a notifications-changed event arrives", async () => {
    mocks.getNotifications.mockResolvedValue(feed([], 0));
    renderBell();
    await waitFor(() => expect(mocks.getNotifications).toHaveBeenCalledTimes(1));

    mocks.getNotifications.mockResolvedValue(feed([aggregatedLike()], 1));
    pushEvent({ kind: "notifications-changed" });

    expect(await screen.findByText("1")).toBeTruthy();
    expect(mocks.getNotifications).toHaveBeenCalledTimes(2);
  });

  it("ignores realtime events that are not about notifications", async () => {
    renderBell();
    await waitFor(() => expect(mocks.getNotifications).toHaveBeenCalledTimes(1));

    pushEvent({
      kind: "post-like",
      postId: "post-1",
      groupId: "group-1",
      likeCount: 5,
      actorId: "user-9",
    });

    expect(mocks.getNotifications).toHaveBeenCalledTimes(1);
  });
});
