import { Hono } from "hono";
import { getProfileByHandle } from "../services/profile";
import { getProfilePosts } from "../services/profile-posts";
import type { AppEnv } from "../http";

/** Public: a profile and its posts are readable without signing in. */
export const profileRoutes = new Hono<AppEnv>()
  .get("/:handle", async (c) => {
    const profile = await getProfileByHandle(c.req.param("handle"));
    if (!profile) return c.json({ error: "Profile not found" }, 404);
    return c.json(profile);
  })

  .get("/:handle/posts", async (c) => {
    const limit = c.req.query("limit");
    const page = await getProfilePosts(
      c.req.param("handle"),
      c.req.query("cursor") || undefined,
      limit ? Number(limit) : undefined,
    );
    return c.json(page);
  });
