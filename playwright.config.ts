import { defineConfig, devices } from "@playwright/test";

// E2E smoke for the static UI. The templates are rendered by a tiny local
// Node server (tests/serve.mjs); every /api/* call is mocked in the test and
// every other non-local request is aborted. No Flask backend, ttnn, torch or
// Tenstorrent hardware is involved.
const PORT = 5055;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node tests/serve.mjs",
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { PORT: String(PORT) },
  },
});
