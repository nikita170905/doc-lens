// Static guards for the client-side attack classes: DOM injection, inline script/style, storage, eval.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../public/", import.meta.url)); // not .pathname: breaks on Windows
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? (f === "vendor" ? [] : walk(join(d, f))) : [join(d, f)]));
const files = walk(root);
const js = files.filter((f) => f.endsWith(".js"));

const FORBIDDEN = [
  [/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|createContextualFragment/, "HTML injection sinks"],
  [/\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*["'`]|setInterval\s*\(\s*["'`]/, "string-to-code"],
  [/\blocalStorage\b|\bsessionStorage\b|document\.cookie/, "persistent client storage (tokens stay in memory)"],
  [/postMessage\s*\(|addEventListener\s*\(\s*["']message["']/, "cross-window messaging (not used; adding it needs origin checks)"],
  [/\.setAttribute\s*\(\s*["'](?:on\w+|style|srcdoc)["']/i, "inline handler/style attributes"],
  [/location\s*(?:\.href)?\s*=(?!=)|window\.open\s*\(/, "navigation sinks fed by data"],
];

const WORKER_BRIDGE_FILES = new Set([
  join(root, "js", "embed.js"),
  join(root, "js", "embed-worker.js"),
]);
const WINDOW_MESSAGE_RE = /\b(?:window|parent|top|opener)\s*\.\s*(?:postMessage\s*\(|addEventListener\s*\(\s*["']message["'])/;

test("browser code has none of the forbidden sinks", () => {
  assert.ok(js.length > 0);
  for (const f of js) {
    const src = readFileSync(f, "utf8").replace(/\/\/.*$/gm, "");
    for (const [re, why] of FORBIDDEN) {
      if (WORKER_BRIDGE_FILES.has(f) && why.startsWith("cross-window messaging")) {
        assert.ok(!WINDOW_MESSAGE_RE.test(src), `${f}: window/cross-window messaging is forbidden even in worker bridge files`);
        continue;
      }
      assert.ok(!re.test(src), `${f}: ${why}`);
    }
  }
});

test("index.html has no inline script, inline style, or event-handler attributes", () => {
  const html = readFileSync(join(root, "index.html"), "utf8");
  for (const m of html.matchAll(/<script\b([^>]*)>/gi)) assert.match(m[1], /\bsrc=/, "script without src");
  assert.ok(!/<style\b/i.test(html), "inline <style>");
  assert.ok(!/\sstyle\s*=/i.test(html), "style attribute");
  assert.ok(!/\son[a-z]+\s*=/i.test(html), "event-handler attribute");
  assert.ok(!/<(iframe|object|embed)\b/i.test(html), "iframe/object/embed");
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/i.test(html), "external URL in HTML");
});

test("worker code never logs request content or secrets", () => {
  for (const f of ["handlers", "llm", "turnstile", "limiter", "index", "session", "validate", "prompt"]) {
    const src = readFileSync(new URL(`../worker/${f}.js`, import.meta.url), "utf8");
    for (const m of src.matchAll(/console\.\w+\(([^)]*)\)/g)) assert.ok(!/question|context|token|key|secret|body|text/i.test(m[1]), `${f}: ${m[0]}`);
  }
});
