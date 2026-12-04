// Tests the Groq key in .dev.vars the same way the Worker calls it, and prints Groq's own answer.
// Run: npm run check:groq     The key itself is never printed.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../.dev.vars", import.meta.url));
const vars = {};
try {
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (line.trim().startsWith("#")) continue;
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) vars[m[1]] = m[2];
  }
} catch {
  console.log("Could not read .dev.vars in the project folder. Create it from .dev.vars.example.");
  process.exit(1);
}

const raw = vars.GROQ_API_KEY || "";
const key = raw.replace(/^["']|["']$/g, "");
const model = (vars.GROQ_MODEL || "llama-3.1-8b-instant").replace(/^["']|["']$/g, "");
console.log(`GROQ_API_KEY present: ${key ? "yes" : "NO (the line is empty or missing)"}`);
if (key) {
  console.log(`  length: ${key.length}, starts with "gsk_": ${key.startsWith("gsk_")}, wrapped in quotes: ${raw !== key}`);
}
console.log(`Model: ${model}`);
if (!key) process.exit(1);

try {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: 'Reply with this JSON object only: {"ok": true}' }],
      temperature: 0,
      max_tokens: 30,
      response_format: { type: "json_object" },
    }),
  });
  const text = await r.text();
  let msg = text;
  try {
    const j = JSON.parse(text);
    msg = j.error?.message || j.choices?.[0]?.message?.content || text;
  } catch { /* keep raw text */ }
  console.log(`HTTP status: ${r.status}`);
  console.log(`Groq says: ${String(msg).slice(0, 400)}`);
  const hints = {
    200: "The key and model work. If the app still fails, tell me and send the terminal output.",
    400: "The request was rejected. Read Groq's message above (often a model or JSON-mode problem).",
    401: "The key is wrong or revoked. Create a new key at console.groq.com and paste it again.",
    403: "Groq refused this account or network (region, VPN or organisation block).",
    404: "The model name is not available to your account. Set GROQ_MODEL in .dev.vars to a model Groq lists.",
    429: "Rate limit reached. Wait a minute and try again.",
  };
  console.log(`=> ${hints[r.status] || "Unexpected status. Send me the lines above."}`);
} catch (e) {
  console.log(`Could not reach Groq at all: ${e && e.cause && e.cause.code ? e.cause.code : e && e.message}`);
  console.log("=> Check your internet connection, VPN, proxy or firewall.");
  process.exit(1);
}
