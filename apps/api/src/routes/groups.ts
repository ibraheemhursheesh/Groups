import { Hono } from "hono";
import {
  createGroup,
  createPost,
  createVideoUploadUrl,
  deleteGroup,
  deletePost,
  editPost,
  getApprovedPosts,
  getGroupPageData,
  handleJoinRequest,
  handlePostApproval,
  kickMember,
  leaveGroup,
  listJoinRequests,
  listMyPendingPosts,
  listPendingPosts,
  listPreviewPosts,
  requestToJoin,
  searchGroupMembers,
  searchGroupPosts,
  setMemberRole,
  setPostInPreview,
  sharePost,
  transferOwnership,
  updateGroupSettings,
} from "../services/groups";
import { isAssignableRole } from "@groupss/shared/roles";
import { fail, readJson, requireString, requireUser, viewerOf, type AppEnv } from "../http";
import { uploadLimit } from "./upload-limit";

const decision = (body: Record<string, unknown>): "approve" | "reject" => {
  const action = body.action;
  if (action !== "approve" && action !== "reject") {
    fail(400, 'action must be "approve" or "reject"');
  }
  return action;
};

export const groupRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .post("/", uploadLimit, async (c) => {
    const result = await createGroup(viewerOf(c), await c.req.formData());
    return c.json(result, 201);
  })

  .get("/:groupId", async (c) => {
    const data = await getGroupPageData(
      viewerOf(c),
      c.req.raw.headers,
      c.req.param("groupId"),
    );
    if (!data) return c.json({ error: "Group not found" }, 404);
    return c.json(data);
  })

  .patch("/:groupId", uploadLimit, async (c) => {
    await updateGroupSettings(
      viewerOf(c),
      c.req.param("groupId"),
      await c.req.formData(),
    );
    return c.body(null, 204);
  })

  .delete("/:groupId", async (c) => {
    await deleteGroup(viewerOf(c), c.req.raw.headers, c.req.param("groupId"));
    return c.body(null, 204);
  })

  // ---- Membership ----------------------------------------------------------

  .post("/:groupId/join", async (c) => {
    await requestToJoin(viewerOf(c), c.req.param("groupId"));
    return c.body(null, 204);
  })

  .post("/:groupId/leave", async (c) => {
    await leaveGroup(viewerOf(c), c.req.param("groupId"));
    return c.body(null, 204);
  })

  .get("/:groupId/join-requests", async (c) => {
    return c.json(await listJoinRequests(viewerOf(c), c.req.param("groupId")));
  })

  .post("/:groupId/join-requests/:requestId", async (c) => {
    await handleJoinRequest(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.param("requestId"),
      decision(await readJson(c)),
    );
    return c.body(null, 204);
  })

  .get("/:groupId/members/search", async (c) => {
    const results = await searchGroupMembers(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.query("q") ?? "",
    );
    return c.json(results);
  })

  .patch("/:groupId/members/:memberId", async (c) => {
    const role = (await readJson(c)).role;
    if (!isAssignableRole(role)) {
      fail(400, 'role must be "member" or "subadmin"');
    }
    await setMemberRole(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.param("memberId"),
      role,
    );
    return c.body(null, 204);
  })

  .post("/:groupId/members/:memberId/ownership", async (c) => {
    await transferOwnership(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.param("memberId"),
    );
    return c.body(null, 204);
  })

  .delete("/:groupId/members/:memberId", async (c) => {
    await kickMember(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.param("memberId"),
    );
    return c.body(null, 204);
  })

  // ---- Preview -------------------------------------------------------------

  .get("/:groupId/preview-posts", async (c) => {
    return c.json(await listPreviewPosts(c.req.param("groupId")));
  })

  .put("/:groupId/preview-posts/:postId", async (c) => {
    await setPostInPreview(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.param("postId"),
      true,
    );
    return c.body(null, 204);
  })

  .delete("/:groupId/preview-posts/:postId", async (c) => {
    await setPostInPreview(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.param("postId"),
      false,
    );
    return c.body(null, 204);
  })

  // ---- Posts ---------------------------------------------------------------

  .get("/:groupId/posts", async (c) => {
    const limit = c.req.query("limit");
    const page = await getApprovedPosts(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.query("cursor") || undefined,
      limit ? Number(limit) : undefined,
    );
    return c.json(page);
  })

  // ?q= the words to look for, all of them; cursor and limit as for the feed.
  .get("/:groupId/posts/search", async (c) => {
    const limit = c.req.query("limit");
    const page = await searchGroupPosts(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.query("q") ?? "",
      c.req.query("cursor") || undefined,
      limit ? Number(limit) : undefined,
    );
    return c.json(page);
  })

  .get("/:groupId/pending-posts", async (c) => {
    return c.json(await listPendingPosts(viewerOf(c), c.req.param("groupId")));
  })

  .get("/:groupId/my-pending-posts", async (c) => {
    return c.json(
      await listMyPendingPosts(viewerOf(c), c.req.param("groupId")),
    );
  })

  .post("/:groupId/posts", uploadLimit, async (c) => {
    const result = await createPost(
      viewerOf(c),
      c.req.raw.headers,
      c.req.param("groupId"),
      await c.req.formData(),
    );
    return c.json(result, 201);
  })

  .patch("/:groupId/posts/:postId", uploadLimit, async (c) => {
    const result = await editPost(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.param("postId"),
      await c.req.formData(),
    );
    return c.json(result);
  })

  .delete("/:groupId/posts/:postId", async (c) => {
    await deletePost(viewerOf(c), c.req.param("groupId"), c.req.param("postId"));
    return c.body(null, 204);
  })

  .post("/:groupId/posts/:postId/moderation", async (c) => {
    await handlePostApproval(
      viewerOf(c),
      c.req.param("groupId"),
      c.req.param("postId"),
      decision(await readJson(c)),
    );
    return c.body(null, 204);
  })

  .post("/:groupId/shares", uploadLimit, async (c) => {
    const result = await sharePost(
      viewerOf(c),
      c.req.raw.headers,
      c.req.param("groupId"),
      await c.req.formData(),
    );
    return c.json(result, 201);
  })

  .post("/:groupId/video-uploads", async (c) => {
    const body = await readJson(c);
    const target = await createVideoUploadUrl(
      viewerOf(c),
      c.req.raw.headers,
      c.req.param("groupId"),
      requireString(body, "ext"),
    );
    return c.json(target, 201);
  });
