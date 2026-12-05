import { Hono } from "hono";
import { env } from "../env";
import type { AppEnv } from "../http";
import { getLinkPreview } from "../services/link-preview";
import { seedTestAccounts } from "../services/seed";

export const linkPreviewRoutes = new Hono<AppEnv>().get("/", async (c) => {
  return c.json(await getLinkPreview(c.get("user"), c.req.query("url") ?? ""));
});

/**
 * Creates the 20 known-password test accounts. It's open to anyone who can
 * reach it, so it's switched off in production unless ENABLE_SEED=true.
 */
export const devRoutes = new Hono<AppEnv>().post("/seed", async (c) => {
  if (!env.ENABLE_SEED) return c.json({ error: "Not found" }, 404);
  await seedTestAccounts();
  return c.body(null, 204);
});
