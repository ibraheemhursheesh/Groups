"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LogOut, Moon } from "lucide-react";
import { authClient, useSession } from "@/app/lib/auth-client";
import { AccountSwitcher } from "@/components/account-switcher";
import { useDarkMode } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

/**
 * Settings, reached from the gear in the bottom and side navs: the theme, and
 * the accounts signed in on this device.
 */
export default function SettingsPage() {
  const router = useRouter();
  const { data: session, isPending } = useSession();
  const [dark, setDark] = useDarkMode();

  const signOut = async () => {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  };

  return (
    <main className="mx-auto max-w-xl px-4 pb-12 pt-6">
      <div className="mb-6 flex items-center gap-2">
        <Link
          href="/"
          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
          aria-label="Home"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
      </div>

      <Section title="Appearance">
        <div className="flex items-center gap-3 px-2 py-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
            <Moon className="size-4" />
          </span>
          <span id="dark-mode-label" className="flex-1 text-sm font-medium">
            Dark mode
          </span>
          <Switch
            checked={dark}
            onChange={setDark}
            labelledBy="dark-mode-label"
          />
        </div>
      </Section>

      {!isPending && session?.user && (
        <>
          <Section title="Accounts">
            <AccountSwitcher />
          </Section>

          <Section>
            <button
              type="button"
              onClick={signOut}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm font-medium text-destructive transition hover:bg-destructive/10"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10">
                <LogOut className="size-4" />
              </span>
              Sign out
            </button>
          </Section>
        </>
      )}
    </main>
  );
}

function Section({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-6">
      {title && (
        <h2 className="mb-1 px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {title}
        </h2>
      )}
      <div className="rounded-xl border bg-card p-1">{children}</div>
    </section>
  );
}

function Switch({
  checked,
  onChange,
  labelledBy,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  labelledBy: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        checked ? "bg-primary" : "bg-muted-foreground/30",
      )}
    >
      <span
        className={cn(
          "inline-block size-5 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-5.5" : "translate-x-0.5",
        )}
      />
    </button>
  );
}
