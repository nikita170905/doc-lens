// Lists the chat models your Groq key can use. Run: node scripts/list-groq-models.mjs
// The key is read from .dev.vars and is never printed.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../.dev.vars", import.meta.url));
let key = "";
try {
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*GROQ_API_KEY\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#")) key = m[1].replace(/^["']|["']$/g, "");
  }
} catch {
  console.log("Could not read .dev.vars in the project folder.");
  process.exit(1);
}
if (!key) {
  console.log("GROQ_API_KEY is empty in .dev.vars.");
  process.exit(1);
}

try {
  const r = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${key}` } });
  console.log(`HTTP status: ${r.status}`);
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !Array.isArray(j.data)) {
    console.log(`Groq says: ${String(j?.error?.message || "unexpected response").slice(0, 300)}`);
    process.exit(1);
  }
  const chat = j.data
    .filter((m) => m.active !== false && !/whisper|tts|orpheus|guard|safeguard|embed/i.test(m.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  console.log(`\nChat models your key can use (${chat.length}):`);
  for (const m of chat) console.log(`  ${m.id}${m.context_window ? `   (context ${m.context_window})` : ""}`);
  console.log('\nPick one and set it in .dev.vars, for example:  GROQ_MODEL=llama-3.3-70b-versatile');
} catch (e) {
  console.log(`Could not reach Groq: ${e && e.cause && e.cause.code ? e.cause.code : e && e.message}`);
  process.exit(1);
}
