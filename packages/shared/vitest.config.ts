import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// See apps/api/vitest.config.ts: one spelling of the drive letter on Windows.
const root = fileURLToPath(new URL(".", import.meta.url)).replace(
  /^[a-z]:/,
  (drive) => drive.toUpperCase(),
);

export default defineConfig({
  root,
  test: {
    environment: "node",
    globals: true,
    include: ["tests/**/*.test.ts"],
  },
});
