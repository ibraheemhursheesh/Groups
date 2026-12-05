import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  // The workspace packages ship TypeScript source, so they're bundled in;
  // everything from npm stays an ordinary runtime dependency.
  noExternal: [/^@groupss\//],
});
