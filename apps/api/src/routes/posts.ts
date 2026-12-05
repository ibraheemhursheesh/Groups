import { Hono } from "hono";
import { createComment, getPostPage } from "../services/comments";
import { toggleLikePost, votePoll } from "../services/groups";
import { readJson, requireString, requireUser, viewerOf, type AppEnv } from "../http";

export const postRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get("/:postId", async (c) => {
    const page = await getPostPage(viewerOf(c), c.req.param("postId"));
    if (!page) return c.json({ error: "Post not found" }, 404);
    return c.json(page);
  })

  .post("/:postId/like", async (c) => {
    return c.json(await toggleLikePost(viewerOf(c), c.req.param("postId")));
  })

  .post("/:postId/poll-vote", async (c) => {
    const body = await readJson(c);
    const result = await votePoll(
      viewerOf(c),
      c.req.raw.headers,
      c.req.param("postId"),
      requireString(body, "optionId"),
    );
    return c.json(result);
  })

  .post("/:postId/comments", async (c) => {
    const body = await readJson(c);
    const parentId = typeof body.parentId === "string" ? body.parentId : null;
    const comment = await createComment(
      viewerOf(c),
      c.req.param("postId"),
      requireString(body, "content"),
      parentId,
    );
    return c.json(comment, 201);
  });
