import fs from "node:fs";
const [name, ...needles] = process.argv.slice(2);
const raw = JSON.parse(fs.readFileSync(`eval/out/${name}.chunks.json`, "utf8"));
const chunks = Array.isArray(raw) ? raw : raw.chunks;
if (!chunks) { console.log("Unexpected shape, keys:", Object.keys(raw)); process.exit(1); }
for (const n of needles) {
  const hits = chunks.filter(c => String(c.text).toLowerCase().includes(n.toLowerCase()));
  console.log(`\n"${n}" -> ${hits.length} chunk(s)`);
  for (const c of hits.slice(0, 5)) console.log(`  page ${c.page} [${c.type}] ${String(c.text).slice(0, 110)}`);
}