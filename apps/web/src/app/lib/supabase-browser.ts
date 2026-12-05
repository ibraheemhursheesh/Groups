"use client";

import { createClient } from "@supabase/supabase-js";

/**
 * Browser Supabase client, used only to push a file straight to Storage through
 * a server-minted signed upload URL — the path that keeps large videos out of
 * the 15MB server-action body limit. It carries the publishable (anon) key,
 * which is safe to ship to the client; every write still needs a signed token.
 */
export const supabaseBrowser = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
);
