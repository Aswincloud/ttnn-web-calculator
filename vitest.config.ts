import { defineConfig } from "vitest/config";

// Front-end unit tests: the Jinja template is rendered with nunjucks and its
// inline scripts run in jsdom with fetch() stubbed. No Flask, ttnn, torch or
// Tenstorrent hardware is needed.
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
