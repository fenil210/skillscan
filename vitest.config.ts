import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@skillscan/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
    },
  },
  test: {
    include: [
      "packages/core/tests/**/*.test.ts",
      "packages/cli/tests/**/*.test.ts",
      "apps/web/tests/**/*.test.ts",
    ],
    environment: "node",
  },
});
