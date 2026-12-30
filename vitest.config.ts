import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Pure-logic tests live in lib/. Route handlers under app/ are tested with their
// outside calls (Supabase, the VPS bridge) mocked, so a node environment is enough.
// jsdom is available in devDeps for future component tests.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)).replace(/\/$/, "") },
  },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts", "app/**/*.test.ts"],
  },
});
