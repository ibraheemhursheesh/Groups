import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NotificationsPage from "@/app/notifications/page";
import { NotificationsProvider } from "@/app/lib/use-notifications";
import { SideNav } from "@/components/side-nav";
import type {
  NotificationFeed,
  NotificationItem,
} from "@groupss/shared/api-types";
import type { RealtimeEvent } from "@groupss/shared/realtime";

const mocks = vi.hoisted(() => ({
  getNotifications: vi.fn(),
  markNotificationsRead: vi.fn(),
  acknowledgeNotification: vi.fn(),
  handlers: [] as Array<(event: RealtimeEvent) => void>,
}));

vi.mock("@/app/lib/auth-client", () => ({
  useSession: () => ({
    data: { user: { id: "author-1", handle: "author", image: null } },
    isPending: false,
  }),
}));

vi.mock("@/lib/api/browser", () => ({
  getNotifications: mocks.getNotifications,
  markNotificationsRead: mocks.markNotificationsRead,
  acknowledgeNotification: mocks.acknowledgeNotification,
}));

// No realtime connection at all: the badge must not depend on one to clear.
vi.mock("@/components/realtime-provider", () => ({
  useRealtimeEvents: (handler: (event: RealtimeEvent) => void) => {
    mocks.handlers[0] = handler;
  },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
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
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
      }}
    >
      {children}
    </a>
  ),
}));

function reply(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: "notification-1",
    type: "comment_reply",
    text: "Person B replied to your comment",
    postId: "post-1",
    groupId: "group-1",
    postPreview: "My comment",
    commentId: "reply-1",
    commentParentId: "comment-1",
    actorNames: ["Person B"],
    actorImages: [null],
    actorCount: 1,
    acknowledged: false,
    updatedAt: new Date("2024-03-01T10:00:00.000Z"),
    ...overrides,
  };
}

const feed = (
  items: NotificationItem[],
  unreadCount: number,
): NotificationFeed => ({ items, unreadCount });

const badge = () => screen.queryByText("2") ?? screen.queryByText("1");

// What the API holds. Marking seen and acknowledging change it the way the
// real endpoints do, so a re-read after either sees the result.
let server: NotificationFeed;

beforeEach(() => {
  mocks.handlers = [];
  server = feed([], 0);
  mocks.getNotifications.mockReset().mockImplementation(async () => server);
  mocks.markNotificationsRead.mockReset().mockImplementation(async () => {
    server = { ...server, unreadCount: 0 };
  });
  mocks.acknowledgeNotification
    .mockReset()
    .mockImplementation(async (id: string) => {
      server = {
        ...server,
        items: server.items.map((item) =>
          item.id === id ? { ...item, acknowledged: true } : item,
        ),
      };
    });
});

describe("notifications badge and page", () => {
  /* The bug: the nav's badge waited on a realtime echo that might never come,
     so it stayed up after the notifications had been looked at. */
  it("clears the nav badge as soon as the bell is clicked", async () => {
    server = feed([reply(), reply({ id: "notification-2" })], 2);
    // The server never answers, and no realtime event arrives.
    mocks.markNotificationsRead.mockReturnValue(new Promise(() => {}));

    render(
      <NotificationsProvider>
        <SideNav />
      </NotificationsProvider>,
    );
    expect(await screen.findByText("2")).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Notifications" }));

    expect(badge()).toBeNull();
    expect(mocks.markNotificationsRead).toHaveBeenCalledTimes(1);
  });

  it("clears the nav badge when the page is opened directly", async () => {
    server = feed([reply()], 1);

    render(
      <NotificationsProvider>
        <SideNav />
        <NotificationsPage />
      </NotificationsProvider>,
    );

    await screen.findByRole("link", { name: /Person B replied to your comment/ });
    await waitFor(() => expect(badge()).toBeNull());
    expect(mocks.markNotificationsRead).toHaveBeenCalledTimes(1);
  });

  it("keeps every row new until it is clicked, then acknowledges it", async () => {
    server = feed(
      [
        reply(),
        reply({
          id: "notification-2",
          text: "Person C liked your post",
          actorNames: ["Person C"],
          type: "post_like",
          commentId: null,
          commentParentId: null,
        }),
      ],
      2,
    );

    render(
      <NotificationsProvider>
        <NotificationsPage />
      </NotificationsProvider>,
    );

    const clicked = await screen.findByRole("link", {
      name: /Person B replied to your comment/,
    });
    await waitFor(() =>
      expect(mocks.markNotificationsRead).toHaveBeenCalled(),
    );
    expect(screen.getAllByText("New")).toHaveLength(2);

    fireEvent.click(clicked);

    expect(mocks.acknowledgeNotification).toHaveBeenCalledWith(
      "notification-1",
    );
    expect(screen.getAllByText("New")).toHaveLength(1);
    // The tint is the bare class; every row also has it on hover.
    expect(
      screen
        .getByRole("link", { name: /Person C liked your post/ })
        .classList.contains("bg-accent/50"),
    ).toBe(true);
    expect(clicked.classList.contains("bg-accent/50")).toBe(false);
  });

  /* While you're looking at the list, a new arrival is seen as it lands: it
     shows up as new in the list, not as a badge over the page you're on. */
  it("marks new arrivals seen while the page is open", async () => {
    server = feed([reply({ acknowledged: true })], 0);

    render(
      <NotificationsProvider>
        <SideNav />
        <NotificationsPage />
      </NotificationsProvider>,
    );
    await screen.findByRole("link", { name: /Person B replied to your comment/ });
    expect(mocks.markNotificationsRead).not.toHaveBeenCalled();

    server = feed(
      [
        reply({
          id: "notification-2",
          text: "Person C replied to your comment",
          actorNames: ["Person C"],
        }),
        reply({ acknowledged: true }),
      ],
      1,
    );
    act(() => {
      for (const handler of mocks.handlers) {
        handler({ kind: "notifications-changed" });
      }
    });

    await screen.findByRole("link", { name: /Person C replied to your comment/ });
    await waitFor(() =>
      expect(mocks.markNotificationsRead).toHaveBeenCalledTimes(1),
    );
    expect(badge()).toBeNull();
    expect(screen.getAllByText("New")).toHaveLength(1);
  });
});
