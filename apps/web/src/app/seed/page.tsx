"use client";

import { useState } from "react";
import { seedTestAccounts } from "@/lib/api/browser";

export default function SeedPage() {
  const [status, setStatus] = useState<"idle" | "running" | "done" | "failed">(
    "idle",
  );

  const handleClick = async () => {
    setStatus("running");
    try {
      await seedTestAccounts();
      setStatus("done");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <div className="flex flex-col items-start gap-3 p-6">
      <button
        type="button"
        onClick={handleClick}
        disabled={status === "running"}
        className="rounded-lg bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
      >
        {status === "running" ? "Creating…" : "Create 20 test accounts"}
      </button>
      {status === "done" && (
        <p className="text-sm text-muted-foreground">Test accounts are ready.</p>
      )}
      {status === "failed" && (
        <p className="text-sm text-destructive">
          Seeding failed. It is disabled in production unless ENABLE_SEED=true.
        </p>
      )}
    </div>
  );
}
