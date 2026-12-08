import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization as orgPlugin, anonymous, multiSession } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { user, session, account, verification, organization, member as memberTable, invitation } from "@groupss/db/schema";
import { db } from "./db";
import { env } from "./env";
import { generateUniqueHandle } from "./lib/handles";

const ac = createAccessControl({
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  organization: ["update", "delete"],
});

const admin = ac.newRole({
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  organization: ["update", "delete"],
});

const member = ac.newRole({
  member: [],
  invitation: [],
  organization: [],
});

// Registered so Better Auth accepts the role on a member row, but granted
// nothing here: its endpoints are public under /api/auth and have no notion of
// "may kick members but not other subadmins". What a subadmin may do is
// checked in the group services instead (see @groupss/shared/roles).
const subadmin = ac.newRole({
  member: [],
  invitation: [],
  organization: [],
});

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification, organization, member: memberTable, invitation },
  }),
  // The API's own public URL: OAuth callbacks land here, so Google's
  // authorized redirect URI is `${BETTER_AUTH_URL}/api/auth/callback/google`.
  baseURL: env.BETTER_AUTH_URL,
  // The web app is a different origin, so it has to be trusted explicitly —
  // both for the CSRF origin check on POSTs and as an allowed `callbackURL`.
  trustedOrigins: env.WEB_ORIGINS,
  advanced: env.COOKIE_DOMAIN
    ? {
        crossSubDomainCookies: { enabled: true, domain: env.COOKIE_DOMAIN },
      }
    : undefined,
  user: {
    additionalFields: {
      // `input: false` keeps these out of the public signup payload — a handle
      // may only be claimed through the validated `setHandle` server action.
      handle: {
        type: "string",
        required: false,
        input: false,
      },
      handleConfirmed: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // Runs for every provider (Google, email/password, anonymous), so a
        // user row can never exist without a handle. Users pick their real one
        // afterwards at /onboarding/handle.
        before: async (newUser) => {
          const handle = await generateUniqueHandle({
            email: newUser.email,
            name: newUser.name,
            isAnonymous: (newUser as { isAnonymous?: boolean | null })
              .isAnonymous,
          });
          return { data: { ...newUser, handle, handleConfirmed: false } };
        },
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
  },
  socialProviders: {
    google: {
      prompt: "select_account",
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    },
  },
  plugins: [
    orgPlugin({
      ac,
      roles: { admin, subadmin, member },
      allowUserToCreateOrganization: true,
      creatorRole: "admin",
      sendInvitationEmail: async () => {},
    }),
    anonymous(),
    multiSession(),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
