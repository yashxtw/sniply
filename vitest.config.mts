import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    globals: false,
  },
  resolve: {
    alias: {
      "@margin/types": path.resolve(__dirname, "packages/types/src/index.ts"),
      "@margin/validation": path.resolve(__dirname, "packages/validation/src/index.ts"),
      "@margin/utils": path.resolve(__dirname, "packages/utils/src/index.ts"),
      "@margin/api-client": path.resolve(__dirname, "packages/api-client/src/index.ts"),
      "next/server": path.resolve(__dirname, "apps/web/node_modules/next/server.js"),
      zod: path.resolve(__dirname, "apps/web/node_modules/zod"),
      "@": path.resolve(__dirname, "apps/web"),
    },
  },
});
