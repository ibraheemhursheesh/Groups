import { createAuthClient } from "better-auth/react";
import { organizationClient, anonymousClient, multiSessionClient, inferAdditionalFields } from "better-auth/client/plugins";
import { PUBLIC_API_URL } from "@/lib/api/http";

export const authClient = createAuthClient({
  // Better Auth lives in the API now; the browser talks to it directly and the
  // session cookie rides along cross-origin.
  baseURL: PUBLIC_API_URL,
  fetchOptions: { credentials: "include" },
  plugins: [
    organizationClient(),
    anonymousClient(),
    multiSessionClient(),
    // Surfaces `handle` / `handleConfirmed` on the client session type. Spelled
    // out rather than inferred from the server config, which lives in the API.
    inferAdditionalFields({
      user: {
        handle: { type: "string", required: false, input: false },
        handleConfirmed: { type: "boolean", required: false, input: false },
      },
    }),
  ],
});

export const { signIn, signOut, signUp, useSession } = authClient;
