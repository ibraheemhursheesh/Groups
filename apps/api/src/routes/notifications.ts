import { Hono } from "hono";
import { getNotifications, markNotificationsRead } from "../services/notifications";
import { requireUser, viewerOf, type AppEnv } from "../http";

export const notificationRoutes = new Hono<AppEnv>()
  // Signed out reads as an empty feed rather than a 401, as it always has: the
  // bell renders the same either way.
  .get("/", async (c) => {
    return c.json(await getNotifications(c.get("user")));
  })

  .post("/read", requireUser, async (c) => {
    await markNotificationsRead(viewerOf(c));
    return c.body(null, 204);
  });
