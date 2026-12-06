import { Hono } from "hono";
import { createComment, getPostPage } from "../services/comments";
import { toggleLikePost, votePoll } from "../services/groups";
import { readJson, requireString, requireUser, viewerOf, type AppEnv } from "../http";
import { uploadLimit } from "./upload-limit";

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

  // Multipart when the comment carries images (repeated "images" files beside
  // "content" and "parentId"), plain JSON otherwise.
  .post("/:postId/comments", uploadLimit, async (c) => {
    const isForm = (c.req.header("content-type") ?? "").startsWith(
      "multipart/form-data",
    );
    let content: string;
    let parentId: string | null;
    let images: File[] = [];
    if (isForm) {
      const form = await c.req.formData();
      const rawContent = form.get("content");
      const rawParent = form.get("parentId");
      content = typeof rawContent === "string" ? rawContent : "";
      parentId = typeof rawParent === "string" && rawParent ? rawParent : null;
      images = form.getAll("images").filter((f): f is File => f instanceof File);
    } else {
      const body = await readJson(c);
      content = requireString(body, "content");
      parentId = typeof body.parentId === "string" ? body.parentId : null;
    }
    const comment = await createComment(
      viewerOf(c),
      c.req.param("postId"),
      content,
      parentId,
      images,
    );
    return c.json(comment, 201);
  });
