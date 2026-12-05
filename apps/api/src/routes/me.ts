import { Hono } from "hono";
import { listHomeGroups } from "../services/groups";
import { checkHandleAvailability, setHandle } from "../services/handle";
import { updateProfile } from "../services/profile";
import { createProfilePost } from "../services/profile-posts";
import { readJson, requireString, requireUser, viewerOf, type AppEnv } from "../http";
import { uploadLimit } from "./upload-limit";

/** Things that only make sense for the signed-in user themselves. */
export const meRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get("/home-groups", async (c) => {
    return c.json(await listHomeGroups(viewerOf(c)));
  })

  .get("/handle-availability", async (c) => {
    const result = await checkHandleAvailability(
      viewerOf(c),
      c.req.query("handle") ?? "",
    );
    return c.json(result);
  })

  .put("/handle", async (c) => {
    const body = await readJson(c);
    return c.json(await setHandle(viewerOf(c), requireString(body, "handle")));
  })

  .patch("/profile", uploadLimit, async (c) => {
    return c.json(await updateProfile(viewerOf(c), await c.req.formData()));
  })

  .post("/profile-posts", uploadLimit, async (c) => {
    const post = await createProfilePost(viewerOf(c), await c.req.formData());
    return c.json(post, 201);
  });
