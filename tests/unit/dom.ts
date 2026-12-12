import { JSDOM, VirtualConsole } from "jsdom";
import { vi } from "vitest";
// @ts-expect-error -- plain ESM helper shared with the e2e server
import { OPERATIONS_WITH_PARAMS, renderIndex } from "../render.mjs";

export type Api = Record<string, (body: any, init: RequestInit) => unknown>;

export const defaultApi: Api = {
  "GET /api/operations/params": () => OPERATIONS_WITH_PARAMS,
  "GET /api/git/info": () => ({ success: true, short_hash: "abc1234", time_ago: "2 hours ago", message: "Fix things" }),
  "GET /api/machine/info": () => ({ success: true, machine_type: "Wormhole N150", device_id: 0 }),
};

/**
 * Load the rendered page into jsdom with its inline scripts running. fetch()
 * only answers the routes in `api`; anything else rejects, so the page can
 * never reach a real backend. alert/confirm are captured.
 */
export async function loadPage(api: Api = {}, opts: { confirm?: boolean } = {}) {
  const routes = { ...defaultApi, ...api };
  const requests: Array<{ method: string; path: string; body: any }> = [];
  const consoleErrors: unknown[][] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("error", (...args: unknown[]) => consoleErrors.push(args));
  virtualConsole.on("jsdomError", (e: Error) => consoleErrors.push([e.message]));

  const alerts: string[] = [];
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    const path = new URL(input, "http://127.0.0.1/").pathname;
    const body = typeof init.body === "string" ? JSON.parse(init.body) : null;
    requests.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) throw new TypeError(`blocked request in test: ${method} ${path}`);
    const data = await handler(body, init);
    return { ok: true, status: 200, json: async () => data } as unknown as Response;
  });

  const dom = new JSDOM(renderIndex(), {
    url: "http://127.0.0.1/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      (window as any).fetch = fetchMock;
      window.alert = (msg?: unknown) => void alerts.push(String(msg));
      window.confirm = () => opts.confirm ?? true;
    },
  });
  const { window } = dom;
  await new Promise<void>((resolve) => {
    if (window.document.readyState === "complete") resolve();
    else window.addEventListener("load", () => resolve());
  });
  await settle();

  const $ = <T extends Element = HTMLElement>(sel: string) => window.document.querySelector(sel) as T | null;
  return {
    window,
    document: window.document,
    $,
    requests,
    alerts,
    consoleErrors,
    /** Read a top-level `const`/`let` from the page's scripts. */
    global: <T = unknown>(name: string) => window.eval(name) as T,
    call: <T = unknown>(fn: string, ...args: unknown[]) => (window as any)[fn](...args) as T,
    type(sel: string, value: string) {
      const el = $(sel) as HTMLInputElement;
      el.value = value;
      el.dispatchEvent(new window.Event("input", { bubbles: true }));
    },
    key(sel: string, keyCode: number) {
      const el = $(sel)!;
      el.dispatchEvent(new window.KeyboardEvent("keydown", { keyCode, bubbles: true } as KeyboardEventInit));
    },
    close: () => window.close(),
  };
}

export const settle = () => new Promise((r) => setTimeout(r, 0));
