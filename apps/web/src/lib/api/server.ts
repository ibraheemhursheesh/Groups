import "server-only";
import { headers } from "next/headers";
import { createEndpoints, type Endpoints } from "./endpoints";
import { createRequester, PUBLIC_API_URL } from "./http";

// Server components can reach the API over a private address when there is
// one (same host, internal network); otherwise they use the public URL.
const SERVER_API_URL = process.env.API_INTERNAL_URL ?? PUBLIC_API_URL;

/**
 * The API as a server component calls it: on behalf of the browser that made
 * this request, by forwarding its cookie. Reading the request headers is also
 * what marks the calling route as dynamic.
 */
export async function serverApi(): Promise<Endpoints> {
  const incoming = await headers();
  const cookie = incoming.get("cookie");

  return createEndpoints(
    createRequester((path, init) =>
      fetch(`${SERVER_API_URL}${path}`, {
        ...init,
        cache: "no-store",
        headers: {
          ...(init.headers as Record<string, string> | undefined),
          ...(cookie ? { cookie } : {}),
        },
      }),
    ),
  );
}

/** The signed-in session for this request, or null. */
export async function getServerSession() {
  const api = await serverApi();
  return api.getSession();
}
