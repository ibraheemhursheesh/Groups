import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { auth } from "./auth";
import { env } from "./env";
import { errorHandler, sessionMiddleware, type AppEnv } from "./http";
import { realtimeRoutes } from "./realtime/route";
import { commentRoutes } from "./routes/comments";
import { groupRoutes } from "./routes/groups";
import { meRoutes } from "./routes/me";
import { devRoutes, linkPreviewRoutes } from "./routes/misc";
import { notificationRoutes } from "./routes/notifications";
import { postRoutes } from "./routes/posts";
import { profileRoutes } from "./routes/profiles";

export function createApp() {
  const app = new Hono<AppEnv>();

  if (process.env.NODE_ENV !== "test") app.use(logger());

  // The web app is another origin, and every call carries the session cookie,
  // so CORS has to name it exactly — a wildcard can't be used with credentials.
  app.use(
    "/api/*",
    cors({
      origin: env.WEB_ORIGINS,
      credentials: true,
      allowHeaders: ["Content-Type"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      maxAge: 600,
    }),
  );

  app.get("/health", (c) => c.json({ ok: true }));

  // Registered before the session middleware so auth requests (sign-in,
  // callbacks, get-session) go straight to Better Auth without resolving the
  // session twice.
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

  app.use("/api/*", sessionMiddleware);

  app.route("/api/realtime", realtimeRoutes);
  app.route("/api/me", meRoutes);
  app.route("/api/groups", groupRoutes);
  app.route("/api/posts", postRoutes);
  app.route("/api/comments", commentRoutes);
  app.route("/api/notifications", notificationRoutes);
  app.route("/api/profiles", profileRoutes);
  app.route("/api/link-preview", linkPreviewRoutes);
  app.route("/api/dev", devRoutes);

  app.notFound((c) => c.json({ error: "Not found" }, 404));
  app.onError(errorHandler);

  return app;
}

export type App = ReturnType<typeof createApp>;
