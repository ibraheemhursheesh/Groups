import { Hono } from "hono";
import {
  deleteComment,
  getReplies,
  toggleLikeComment,
  updateComment,
} from "../services/comments";
import { readJson, requireString, requireUser, viewerOf, type AppEnv } from "../http";

export const commentRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get("/:commentId/replies", async (c) => {
    return c.json(await getReplies(viewerOf(c), c.req.param("commentId")));
  })

  .post("/:commentId/like", async (c) => {
    return c.json(await toggleLikeComment(viewerOf(c), c.req.param("commentId")));
  })

  // Author only; the service refuses anyone else.
  .patch("/:commentId", async (c) => {
    const body = await readJson(c);
    return c.json(
      await updateComment(
        viewerOf(c),
        c.req.param("commentId"),
        requireString(body, "content"),
      ),
    );
  })

  .delete("/:commentId", async (c) => {
    await deleteComment(viewerOf(c), c.req.param("commentId"));
    return c.body(null, 204);
  });
