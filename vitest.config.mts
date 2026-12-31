import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // "server-only" throws outside a React Server bundle; tests run in Node.
      "server-only": path.resolve(import.meta.dirname, "tests/empty.ts"),
    },
  },
  test: {
    environment: "node",
    testTimeout: 30_000,
    // The evals call a paid model, so they run only through "pnpm eval".
    include: process.env.EVAL ? ["evals/**/*.eval.ts"] : ["tests/**/*.test.ts"],
  },
});
