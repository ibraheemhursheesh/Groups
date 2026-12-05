import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { pool } from "./db";
import { assertEnv, env } from "./env";

assertEnv();

const app = createApp();

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
  console.log(`Accepting browser requests from: ${env.WEB_ORIGINS.join(", ")}`);
});

let shuttingDown = false;

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);

  // SSE connections never end on their own, so `close()` alone would wait on
  // them forever. Drop them; browsers reconnect to the next instance.
  server.close();
  (server as { closeAllConnections?: () => void }).closeAllConnections?.();

  pool
    .end()
    .catch((error) => console.error("failed to close the database pool", error))
    .finally(() => process.exit(0));
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
