// Minimal local server for the E2E smoke: serves the Jinja templates rendered
// without Flask. It deliberately has NO /api routes; Playwright mocks those
// per test, so no ttnn/torch backend or Tenstorrent hardware is needed.
import { createServer } from "node:http";
import { renderIndex, renderLogin } from "./render.mjs";

const port = Number(process.env.PORT || 5055);
const pages = {
  "/": () => renderIndex(),
  "/login": () => renderLogin(),
  "/login-locked": () => renderLogin({ error: "Too many failed attempts. Account locked for 15 minutes.", lockout: true }),
};

createServer((req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  const render = pages[path];
  if (!render) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not served by the test server" }));
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(render());
}).listen(port, "127.0.0.1", () => console.log(`fixture server on http://127.0.0.1:${port}`));
