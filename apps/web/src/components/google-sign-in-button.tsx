"use client";

import { useState } from "react";
import { authClient } from "@/app/lib/auth-client";

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
      <path
        fill="#4285F4"
        d="M21.35 12.23c0-.71-.06-1.4-.18-2.05H12v3.88h5.24a4.48 4.48 0 0 1-1.94 2.94v2.44h3.14c1.84-1.69 2.91-4.18 2.91-7.21Z"
      />
      <path
        fill="#34A853"
        d="M12 21.67c2.63 0 4.84-.87 6.45-2.36l-3.14-2.44c-.87.58-1.98.93-3.31.93-2.54 0-4.69-1.72-5.46-4.03H3.3v2.52A9.74 9.74 0 0 0 12 21.67Z"
      />
      <path
        fill="#FBBC05"
        d="M6.54 13.77a5.85 5.85 0 0 1 0-3.54V7.71H3.3a9.75 9.75 0 0 0 0 8.58l3.24-2.52Z"
      />
      <path
        fill="#EA4335"
        d="M12 6.2c1.43 0 2.72.49 3.73 1.46l2.8-2.8C16.84 3.27 14.63 2.33 12 2.33a9.74 9.74 0 0 0-8.7 5.38l3.24 2.52C7.31 7.92 9.46 6.2 12 6.2Z"
      />
    </svg>
  );
}

/**
 * Starts the Google OAuth flow on the API. Google redirects back to the API,
 * which sets the session cookie and then sends the browser to `callbackURL` —
 * an absolute URL, because "/" would mean the API's own root.
 */
export function GoogleSignInButton() {
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: `${window.location.origin}/`,
    });
    // On success the browser is already navigating away to Google.
    if (error) setLoading(false);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      className="flex w-full items-center justify-center gap-3 rounded-xl border bg-card px-4 py-3.5 text-sm font-semibold text-foreground shadow-sm transition hover:bg-muted focus:outline-none focus:ring-4 focus:ring-primary/20 disabled:cursor-wait disabled:opacity-60"
    >
      <GoogleMark />
      Continue with Google
    </button>
  );
}
