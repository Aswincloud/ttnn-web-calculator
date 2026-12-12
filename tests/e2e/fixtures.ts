import { test as base, expect, type Route } from "@playwright/test";
// @ts-expect-error -- plain ESM helper
import { OPERATIONS_WITH_PARAMS } from "../render.mjs";

type Handler = (body: any) => unknown;

/**
 * `api` mocks the Flask backend: each test registers handlers by
 * "METHOD /path"; unmocked /api calls get a 501 and are recorded. Anything
 * that isn't the local fixture server is aborted.
 */
export const test = base.extend<{ api: { on(key: string, h: Handler): void; calls: Array<{ key: string; body: any }>; unmocked: string[]; external: string[] } }>({
  api: async ({ context, baseURL }, use) => {
    const handlers = new Map<string, Handler>([
      ["GET /api/operations/params", () => OPERATIONS_WITH_PARAMS],
      ["GET /api/git/info", () => ({ success: true, short_hash: "abc1234", time_ago: "2 hours ago", message: "Bump tt-metal" })],
      ["GET /api/machine/info", () => ({ success: true, machine_type: "Wormhole N150 (mock)", device_id: 0 })],
    ]);
    const state = { calls: [] as Array<{ key: string; body: any }>, unmocked: [] as string[], external: [] as string[] };
    await context.route("**/*", async (route: Route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== new URL(baseURL!).origin) {
        state.external.push(req.url());
        return route.abort("blockedbyclient");
      }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      const key = `${req.method()} ${url.pathname}`;
      const body = req.postData() ? JSON.parse(req.postData()!) : null;
      state.calls.push({ key, body });
      const h = handlers.get(key);
      if (!h) {
        state.unmocked.push(key);
        return route.fulfill({ status: 501, json: { success: false, error: `unmocked ${key}` } });
      }
      return route.fulfill({ json: await h(body) });
    });
    await use({ on: (k, h) => void handlers.set(k, h), ...state });
  },
});

export { expect };
