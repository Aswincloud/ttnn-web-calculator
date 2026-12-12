// Render the Flask/Jinja templates WITHOUT Flask, ttnn, torch or hardware.
//
// The templates only use a tiny Jinja subset ({{ x | tojson }}, dict.items()
// loops, {% if %}), which nunjucks handles in Jinja-compat mode. The operation
// lists are read straight out of app.py so the test fixture can't drift from
// what the real server renders.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import nunjucks from "nunjucks";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

nunjucks.installJinjaCompat();
const env = new nunjucks.Environment(new nunjucks.FileSystemLoader(join(ROOT, "templates")), { autoescape: true });

// Flask's |tojson: JSON with <, >, &, ' escaped so it is safe inside <script>.
env.addFilter("tojson", (v) =>
  new nunjucks.runtime.SafeString(
    JSON.stringify(v)
      .replace(/</g, "\\u003c")
      .replace(/>/g, "\\u003e")
      .replace(/&/g, "\\u0026")
      .replace(/'/g, "\\u0027"),
  ),
);

/** Pull a top-level `NAME = { ... }` Python dict literal out of app.py as JSON. */
export function pyDict(name) {
  const src = readFileSync(join(ROOT, "app.py"), "utf8");
  const start = src.indexOf(`\n${name} = {`);
  if (start < 0) throw new Error(`app.py: ${name} not found`);
  let i = src.indexOf("{", start);
  let depth = 0;
  let end = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) { end = j + 1; break; }
  }
  const literal = src
    .slice(i, end)
    .replace(/#.*$/gm, "")
    .replace(/'/g, '"')
    .replace(/\bTrue\b/g, "true")
    .replace(/\bFalse\b/g, "false")
    .replace(/\bNone\b/g, "null")
    .replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(literal);
}

export const OPERATIONS = pyDict("OPERATIONS");
export const OPERATIONS_WITH_PARAMS = pyDict("OPERATIONS_WITH_PARAMS");

export function renderIndex(operations = OPERATIONS) {
  return env.render("index.html", { operations });
}

export function renderLogin(ctx = {}) {
  return env.render("login.html", ctx);
}
