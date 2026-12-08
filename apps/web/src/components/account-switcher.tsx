"use client";

import { useState, useEffect, useCallback } from "react";
import { ArrowLeftRight, Check, ChevronRight, Plus, X } from "lucide-react";
import { authClient, useSession } from "@/app/lib/auth-client";
import { VaulDrawer, useIsMobile } from "@/components/ui/vaul-drawer";
import { cn } from "@/lib/utils";

type DeviceSession = {
  session: {
    token: string;
    userId: string;
    expiresAt: Date;
  };
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
  };
};

const addAccount = () => {
  window.location.href = "/?add-account=true";
};

/**
 * The accounts section of the settings page. On desktop the accounts are
 * listed in place; on mobile a single "Switch account" row opens them in a
 * bottom drawer, so the settings page stays short.
 */
export function AccountSwitcher() {
  const { data: current } = useSession();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);

  // Loaded up front, so the drawer opens on a full list rather than an empty
  // one that fills in.
  const refresh = useCallback(async () => {
    const { data } = await authClient.multiSession.listDeviceSessions();
    if (data) setSessions(data as DeviceSession[]);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const list = (
    <AccountList
      sessions={sessions}
      currentUserId={current?.user.id}
      onChange={refresh}
    />
  );

  if (!isMobile) return list;

  const others = sessions.length - 1;

  return (
    <VaulDrawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition hover:bg-accent/50"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
            <ArrowLeftRight className="size-4" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-medium">Switch account</span>
            {others > 0 && (
              <span className="text-xs text-muted-foreground">
                {others} other {others === 1 ? "account" : "accounts"} signed in
              </span>
            )}
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </button>
      }
    >
      <h2 className="mb-3 px-2 text-lg font-semibold">Switch account</h2>
      {list}
    </VaulDrawer>
  );
}

/**
 * Every account signed in on this device. Tapping one switches to it; the
 * current one is ticked. Other accounts can be signed out of here, and
 * another one added.
 */
function AccountList({
  sessions,
  currentUserId,
  onChange,
}: {
  sessions: DeviceSession[];
  currentUserId: string | undefined;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);

  const switchTo = async (token: string) => {
    setBusy(token);
    await authClient.multiSession.setActive({ sessionToken: token });
    window.location.reload();
  };

  const revoke = async (token: string) => {
    setBusy(token);
    await authClient.multiSession.revoke({ sessionToken: token });
    setBusy(null);
    onChange();
  };

  return (
    <ul className="flex flex-col">
      {sessions.map((s) => {
        const active = s.user.id === currentUserId;
        const label = s.user.name || s.user.email;

        return (
          <li key={s.session.token} className="flex items-center gap-1">
            <button
              type="button"
              disabled={active || busy !== null}
              onClick={() => switchTo(s.session.token)}
              aria-current={active ? "true" : undefined}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2.5 text-left transition",
                !active && "hover:bg-accent/50 disabled:opacity-60",
              )}
            >
              {s.user.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={s.user.image}
                  alt=""
                  className="size-9 shrink-0 rounded-full object-cover"
                />
              ) : (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm">
                  {label.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">{label}</span>
                {s.user.name && (
                  <span className="truncate text-xs text-muted-foreground">
                    {s.user.email}
                  </span>
                )}
              </span>
              {active && (
                <Check
                  className="ml-auto size-4 shrink-0 text-primary"
                  aria-label="Current account"
                />
              )}
            </button>
            {!active && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => revoke(s.session.token)}
                aria-label={`Sign out of ${label}`}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-60"
              >
                <X className="size-4" />
              </button>
            )}
          </li>
        );
      })}
      <li>
        <button
          type="button"
          onClick={addAccount}
          className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm transition hover:bg-accent/50"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed text-muted-foreground">
            <Plus className="size-4" />
          </span>
          Add another account
        </button>
      </li>
    </ul>
  );
}
