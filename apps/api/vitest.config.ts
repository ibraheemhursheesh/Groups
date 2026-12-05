import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// On Windows a shell can hand us `c:\…` while Node resolves modules to `C:\…`;
// the two spellings make different module ids and `vi.mock` silently stops
// matching. Pinning the root to one spelling keeps mocks working everywhere.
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
