"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Home, Settings, User, type LucideIcon } from "lucide-react";
import { useSession } from "@/app/lib/auth-client";
import { useNotifications } from "@/app/lib/use-notifications";
import { cn } from "@/lib/utils";

/**
 * The desktop counterpart of {@link BottomNav}, laid out like Bluesky's: a
 * column to the left of the page holding Home, Notifications, Profile and
 * Settings. From
 * `md` it is a rail of icons; from `xl`, where there is room, each icon gets
 * its label. The page you are on shows in bold with a filled icon. Renders only
 * for a signed-in user, as the bottom nav does.
 */
export function SideNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const { unreadCount, markSeen } = useNotifications();
  const user = session?.user as
    | { handle?: string; image?: string | null }
    | undefined;

  if (!user) return null;

  const profileHref = user.handle ? `/profile/${user.handle}` : "/";
  const onProfile = pathname === profileHref;

  return (
    <nav
      aria-label="Primary"
      className="sticky top-0 hidden h-dvh w-20 shrink-0 flex-col items-center gap-0 self-start overflow-y-auto p-4 md:flex xl:w-60 xl:items-stretch"
    >
      <NavItem href="/" label="Home" icon={Home} active={pathname === "/"} />
      <NavItem
        href="/notifications"
        label="Notifications"
        icon={Bell}
        active={pathname === "/notifications"}
        badge={unreadCount}
        // Heading to the list is seeing it: the badge goes now, not once the
        // page has loaded.
        onClick={markSeen}
      />
      <NavItem href={profileHref} label="Profile" active={onProfile}>
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.image}
            alt=""
            className={cn(
              "size-6 rounded-full object-cover",
              onProfile && "ring-2 ring-foreground",
            )}
          />
        ) : (
          <User className="size-6" />
        )}
      </NavItem>
      <NavItem
        href="/settings"
        label="Settings"
        icon={Settings}
        active={pathname === "/settings"}
        // A filled gear is a solid blob; the active state is the bold label
        // and a thicker stroke instead.
        fill={false}
      />
    </nav>
  );
}

function NavItem({
  href,
  label,
  icon: Icon,
  active,
  badge = 0,
  fill = true,
  onClick,
  children,
}: {
  href: string;
  label: string;
  icon?: LucideIcon;
  active: boolean;
  badge?: number;
  /** Whether the active icon is drawn filled. */
  fill?: boolean;
  onClick?: () => void;
  /** Drawn in place of `icon`, e.g. the profile picture. */
  children?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      // The label is hidden on the icon-only rail, so the name lives here.
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className="flex items-center gap-3 rounded-full p-3 transition-colors hover:bg-muted"
    >
      <span className="relative flex size-6 shrink-0 items-center justify-center">
        {children ??
          (Icon && (
            <Icon
              className="size-6"
              fill={active && fill ? "currentColor" : "none"}
              strokeWidth={active && !fill ? 2.5 : 2}
            />
          ))}
        {badge > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-white">
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </span>
      <span
        className={cn(
          "hidden pr-2 text-lg leading-6 xl:inline",
          active && "font-bold",
        )}
      >
        {label}
      </span>
    </Link>
  );
}
