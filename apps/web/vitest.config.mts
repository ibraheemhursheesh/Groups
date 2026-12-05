import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// On Windows a shell can hand us `c:\…` while Node resolves modules to `C:\…`;
// the two spellings make different module ids and `vi.mock` silently stops
// matching. Pinning the root to one spelling keeps mocks working everywhere.
const root = fileURLToPath(new URL(".", import.meta.url)).replace(
  /^[a-z]:/,
  (drive) => drive.toUpperCase(),
);

export default defineConfig({
  root,
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
  },
  // Importing a CSS module from a component sends the file through Vite's CSS
  // pipeline, which chokes on the Tailwind v4 PostCSS config. Tests don't need
  // real styles, so give Vite an empty PostCSS config instead of the project's.
  css: {
    postcss: { plugins: [] },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./tests/setup.ts",
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
