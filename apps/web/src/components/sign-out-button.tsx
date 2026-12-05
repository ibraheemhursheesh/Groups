"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/app/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();

  const handleClick = async () => {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-600"
    >
      Sign out
    </button>
  );
}
