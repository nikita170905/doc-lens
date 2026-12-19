// Compare two saved `node eval/run.mjs ... --debug` outputs (before and after) and list the questions
// whose best matching rank changed. Usage: node eval/compare-debug.mjs <before.txt> <after.txt>
// A result counts as a hit when document, page and quote all match (docOk, pageOk, quoteOk).
import { readFileSync } from "node:fs";

export function decodeText(buffer) {
  const text = buffer[0] === 0xff && buffer[1] === 0xfe ? buffer.toString("utf16le") : buffer.toString("utf8");
  return text.replace(/^\uFEFF/, "");
}

// Returns Map<itemId, best rank or null>. Reads lines such as "[debug] item id=x ..." and "[debug] rank=3 ... docOk=true pageOk=true quoteOk=true".
export function bestRanks(text) {
  const result = new Map();
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const item = line.match(/^\[debug\] item id=(\S+)/);
    if (item) { current = item[1]; result.set(current, null); continue; }
    const rank = line.match(/^\[debug\] rank=(\d+) .* docOk=true pageOk=true quoteOk=true\s*$/);
    if (rank && current && result.get(current) === null) result.set(current, Number(rank[1]));
  }
  return result;
}

export function compareRanks(before, after) {
  const rows = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const b = before.has(id) ? before.get(id) : undefined;
    const a = after.has(id) ? after.get(id) : undefined;
    const hit5 = (r) => r !== null && r !== undefined && r <= 5;
    let change = "same";
    if (b === undefined || a === undefined) change = "missing in one file";
    else if (hit5(b) && !hit5(a)) change = "LOST from top 5";
    else if (!hit5(b) && hit5(a)) change = "GAINED in top 5";
    else if (b !== a) change = "rank moved";
    rows.push({ id, before: b ?? null, after: a ?? null, change });
  }
  return rows;
}

if (process.argv[1] && process.argv[1].endsWith("compare-debug.mjs")) {
  const [beforePath, afterPath] = process.argv.slice(2);
  if (!beforePath || !afterPath) throw new Error("Usage: node eval/compare-debug.mjs <before.txt> <after.txt>");
  const before = bestRanks(decodeText(readFileSync(beforePath)));
  const after = bestRanks(decodeText(readFileSync(afterPath)));
  const rows = compareRanks(before, after);
  const top5 = (map) => [...map.values()].filter((r) => r !== null && r <= 5).length;
  console.log(`Items: before=${before.size}, after=${after.size}. Hits in top 5: before=${top5(before)}, after=${top5(after)}`);
  console.log("| item | best rank before | best rank after | change |\n| --- | --- | --- | --- |");
  for (const row of rows.filter((r) => r.change !== "same")) console.log(`| ${row.id} | ${row.before ?? "none"} | ${row.after ?? "none"} | ${row.change} |`);
  if (rows.every((r) => r.change === "same")) console.log("| (no item changed) | | | |");
}
