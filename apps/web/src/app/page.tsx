import { CreateGroupDialog } from "@/components/create-group-dialog";
import { GuestSignInButton } from "@/components/guest-sign-in-button";
import { EmailSignInForm } from "@/components/email-sign-in-form";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { SignOutButton } from "@/components/sign-out-button";
import { getServerSession, serverApi } from "@/lib/api/server";
import { requireConfirmedHandle } from "@/app/lib/require-handle";
import { HomeGroups } from "@/app/home-groups";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ "add-account"?: string }>;
}) {
  const { "add-account": addAccount } = (await searchParams) || {};
  const session = await getServerSession();

  if (!session || addAccount !== undefined) {
    return (
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-6 py-12">
        <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-primary/15 blur-3xl" />
        <div className="absolute -bottom-40 -right-24 h-[28rem] w-[28rem] rounded-full bg-primary/10 blur-3xl" />

        <section className="relative w-full max-w-md rounded-3xl border bg-card p-8 shadow-[0_24px_80px_-30px_rgba(0,0,0,0.2)] sm:p-10">
          <div className="mb-10 text-center">
            <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-lg font-bold text-primary-foreground shadow-lg shadow-primary/25">
              G
            </div>
            <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-primary">
              Welcome back
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">
              Sign in to Groupss
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Connect with your team and keep every conversation in one place.
            </p>
          </div>
          <GoogleSignInButton />

          <div className="relative my-4">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-card px-2 text-muted-foreground">or</span>
            </div>
          </div>

          <GuestSignInButton />

          <div className="relative my-4">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-card px-2 text-muted-foreground">or</span>
            </div>
          </div>

          <EmailSignInForm />

          <p className="mt-8 text-center text-xs leading-5 text-muted-foreground">
            By continuing, you agree to the Groupss terms and privacy policy.
          </p>
        </section>
      </main>
    );
  }

  requireConfirmedHandle(session);

  return <Dashboard />;
}

async function Dashboard() {
  const api = await serverApi();
  const { joined, discover } = await api.listHomeGroups();

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <div className="mb-8 flex items-center justify-between flex-wrap">
        {/* Kept in the DOM but hidden on every viewport (display: none). */}
        <div className="hidden items-center gap-3">
          <CreateGroupDialog />
          <SignOutButton />
        </div>
      </div>

      <HomeGroups joined={joined} discover={discover} />
    </div>
  );
}
