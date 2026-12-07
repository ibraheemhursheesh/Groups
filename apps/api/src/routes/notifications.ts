import { Hono } from "hono";
import {
  acknowledgeNotification,
  getNotifications,
  markNotificationsRead,
} from "../services/notifications";
import { requireUser, viewerOf, type AppEnv } from "../http";

export const notificationRoutes = new Hono<AppEnv>()
  // Signed out reads as an empty feed rather than a 401, as it always has: the
  // bell renders the same either way.
  .get("/", async (c) => {
    return c.json(await getNotifications(c.get("user")));
  })

  // Seen: clears the badge for everything currently on it.
  .post("/read", requireUser, async (c) => {
    await markNotificationsRead(viewerOf(c));
    return c.body(null, 204);
  })

  // Acknowledged: one notification was clicked, so it stops showing as new.
  .post("/:id/acknowledge", requireUser, async (c) => {
    await acknowledgeNotification(viewerOf(c), c.req.param("id"));
    return c.body(null, 204);
  });
