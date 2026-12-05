import type { Context, ErrorHandler, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { isAPIError } from "better-auth/api";
import type { ApiErrorBody } from "@groupss/shared/api-types";
import { auth, type AuthSession } from "./auth";

export type Viewer = AuthSession["user"];

export type AppEnv = {
  Variables: {
    user: Viewer | null;
    session: AuthSession["session"] | null;
  };
};

/**
 * Resolves the session once per request so every handler can read it from
 * the context instead of asking Better Auth again.
 */
export const sessionMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const result = await auth.api.getSession({ headers: c.req.raw.headers });
  c.set("user", result?.user ?? null);
  c.set("session", result?.session ?? null);
  await next();
};

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get("user")) {
    return c.json<ApiErrorBody>({ error: "Not authenticated" }, 401);
  }
  await next();
};

/** The signed-in user, for handlers mounted behind {@link requireUser}. */
export function viewerOf(c: Context<AppEnv>): Viewer {
  const user = c.get("user");
  if (!user) throw new HTTPException(401, { message: "Not authenticated" });
  return user;
}

/** Ends the request with an error the client is meant to see. */
export function fail(status: ContentfulStatusCode, message: string): never {
  throw new HTTPException(status, { message });
}

/** The request body as an object, or a 400 if it isn't JSON. */
export async function readJson(c: Context): Promise<Record<string, unknown>> {
  try {
    const body = await c.req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  fail(400, "Expected a JSON object body");
}

/** A string field from a parsed JSON body, or a 400 when it's missing. */
export function requireString(
  body: Record<string, unknown>,
  key: string,
): string {
  const value = body[key];
  if (typeof value !== "string") fail(400, `Missing "${key}"`);
  return value;
}

export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  if (err instanceof HTTPException) {
    return c.json<ApiErrorBody>({ error: err.message }, err.status);
  }
  // Better Auth's server API (createOrganization, removeMember, …) throws these
  // with a status and a message meant for the caller.
  if (isAPIError(err)) {
    const status = (
      typeof err.statusCode === "number" ? err.statusCode : 400
    ) as ContentfulStatusCode;
    const message =
      (err.body as { message?: string } | undefined)?.message ?? err.message;
    return c.json<ApiErrorBody>({ error: message }, status);
  }
  console.error(`${c.req.method} ${c.req.path} failed`, err);
  return c.json<ApiErrorBody>({ error: "Internal server error" }, 500);
};
