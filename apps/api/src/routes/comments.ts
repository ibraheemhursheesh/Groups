import { Hono } from "hono";
import { getReplies, toggleLikeComment } from "../services/comments";
import { requireUser, viewerOf, type AppEnv } from "../http";

export const commentRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get("/:commentId/replies", async (c) => {
    return c.json(await getReplies(viewerOf(c), c.req.param("commentId")));
  })

  .post("/:commentId/like", async (c) => {
    return c.json(await toggleLikeComment(viewerOf(c), c.req.param("commentId")));
  });
