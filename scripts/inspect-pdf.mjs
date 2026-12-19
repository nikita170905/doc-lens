import { readFile, mkdir, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { numberingGaps } from "../eval/extract-core.js";
import { pdfTextItemsToLayoutItems } from "../public/js/core/pdftext.js";
import { groupLines, buildChunks, classifyLines, stripRunningLines, fontProfile, columnGutter } from "../public/js/core/layout.js";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/inspect-pdf.mjs <file.pdf>");
  process.exit(1);
}

const input = resolve(file);
const bytes = await readFile(input);
const loadingTask = pdfjs.getDocument({
  data: new Uint8Array(bytes),
  isEvalSupported: false,
  enableXfa: false,
  disableAutoFetch: true,
  standardFontDataUrl: `${resolve("public/vendor/pdfjs/standard_fonts").replace(/\\/g, "/")}/`,
});
const pdf = await loadingTask.promise;

const items = [];
for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  items.push(...pdfTextItemsToLayoutItems(content.items, pageNumber));
}

const lines = groupLines(items);
const chunks = buildChunks({
  docId: "inspect",
  docTitle: basename(input, extname(input)),
  lines,
});

const counts = {};
for (const chunk of chunks) counts[chunk.type] = (counts[chunk.type] || 0) + 1;
const classified = classifyLines(stripRunningLines(lines).lines);
const headings = classified.filter((line) => line.kind === "heading");
const tableRows = chunks.filter((chunk) => chunk.type === "table_row").slice(0, 5);
const textChunks = chunks.filter((chunk) => chunk.type === "text").slice(0, 3);

console.log(`Page count: ${pdf.numPages}`);
console.log(`Line count: ${lines.length}`);
console.log(`Chunk counts: ${Object.entries(counts).map(([type, count]) => `${type}=${count}`).join(", ")}`);
const running = stripRunningLines(lines);
const spanning = chunks.filter((chunk) => new Set(chunk.lines.map((line) => line.page)).size > 1).length;
console.log(`Chunks spanning more than one page: ${spanning}`);
console.log(`Removed running header/footer lines: ${running.removed}${lines.length === 0 ? " (no text lines: scanned or empty PDF)" : ""}`);
for (const p of running.patterns.slice(0, 5)) console.log(`- ${p.side}: "${p.pattern}" on ${p.pages} pages (${p.lines} lines)`);
console.log(`Headings: ${headings.length} (first 40 shown: page, size, signal, font, text)`);
for (const heading of headings.slice(0, 40)) console.log(`- p${heading.page} ${heading.fontSize.toFixed(1)} ${heading.headingBy || "-"} ${heading.font || "-"} | ${heading.text}`);
const itemsByPage = new Map();
for (const item of items) {
  if (!itemsByPage.has(item.page)) itemsByPage.set(item.page, []);
  itemsByPage.get(item.page).push(item);
}
const columnPages = [...itemsByPage.entries()].filter(([, pageItems]) => columnGutter(pageItems) !== null).map(([page]) => page);
console.log(`Pages read as two columns: ${columnPages.length}${columnPages.length ? ` (first: ${columnPages.slice(0, 15).join(", ")})` : ""}`);
const profile = fontProfile(lines);
console.log(`Font profile: body font ${profile.bodyFont || "unknown"}; other fonts carry ${(100 * profile.otherShare).toFixed(1)}% of non-table characters; font signal ${profile.signalOn ? "ON" : "OFF"}`);
const gaps = numberingGaps(headings.map((h) => h.text));
console.log(`Numbering gaps (possible missed headings): ${gaps.length ? gaps.slice(0, 40).join(", ") : "none"}`);
const bySection = new Map();
for (const chunk of chunks) bySection.set(chunk.section, (bySection.get(chunk.section) || 0) + 1);
const sections = [...bySection.entries()].sort((a, b) => b[1] - a[1]);
console.log(`Distinct non-empty section values: ${sections.filter(([name]) => name).length}`);
console.log("Top 5 section values by share of chunks:");
for (const [name, count] of sections.slice(0, 5)) console.log(`- ${((100 * count) / chunks.length).toFixed(1)}% (${count}) ${name.slice(0, 110) || "(empty)"}`);
const pageTotals = new Map();
const pageHeadings = new Map();
for (const line of classified) {
  pageTotals.set(line.page, (pageTotals.get(line.page) || 0) + 1);
  if (line.kind === "heading") pageHeadings.set(line.page, (pageHeadings.get(line.page) || 0) + 1);
}
let worst = [0, 0];
for (const [page, count] of pageHeadings) if (count / pageTotals.get(page) > worst[0]) worst = [count / pageTotals.get(page), page];
console.log(`Highest share of lines that are headings on one page: ${(100 * worst[0]).toFixed(0)}% (page ${worst[1] || "none"})`);
const crowded = [...pageHeadings.entries()].map(([page, count]) => [page, count, pageTotals.get(page)]).sort((a, b) => b[1] / b[2] - a[1] / a[2]).slice(0, 3);
console.log("Pages with the highest heading share (first 8 headings each):");
for (const [page, count, total] of crowded) {
  console.log(`- page ${page}: ${count} of ${total} lines`);
  for (const heading of headings.filter((h) => h.page === page).slice(0, 8)) console.log(`    ${heading.fontSize.toFixed(1)} ${heading.headingBy || "-"} ${heading.font || "-"} | ${heading.text.slice(0, 90)}`);
}
const fontStats = new Map();
for (const line of lines) {
  if (!line.font) continue;
  if (!fontStats.has(line.font)) fontStats.set(line.font, { chars: 0, pages: new Set() });
  fontStats.get(line.font).chars += line.text.length;
  fontStats.get(line.font).pages.add(line.page);
}
const fontTotal = [...fontStats.values()].reduce((sum, f) => sum + f.chars, 0);
console.log(`Distinct single-font line ids: ${fontStats.size}${fontStats.size === 0 ? " (no font information)" : ""}`);
for (const [id, f] of [...fontStats.entries()].sort((a, b) => b[1].chars - a[1].chars).slice(0, 3)) console.log(`- ${id}: ${((100 * f.chars) / fontTotal).toFixed(1)}% of characters, on ${f.pages.size} pages`);
const tableChunks = chunks.filter((c) => c.type === "table_row");
const named = tableChunks.filter((c) => c.table?.header?.some(Boolean)).length;
const loneSymbol = tableChunks.filter((c) => c.table?.cells?.some((cell) => /^\p{Sc}$|^[%)]$/u.test(cell))).length;
const fallback = tableChunks.filter((c) => /col\d+:/.test(c.indexText)).length;
console.log(`Table rows: ${tableChunks.length}; with a header: ${named}; with a lone currency/percent/bracket cell: ${loneSymbol}; with a col<N> fallback name: ${fallback}`);
console.log("First 5 table_row chunks:");
for (const chunk of tableRows) {
  console.log(`- text: ${chunk.text}`);
  console.log(`  indexText: ${chunk.indexText}`);
}
console.log("3 sample text chunks:");
for (const chunk of textChunks) console.log(`- page ${chunk.page}: ${chunk.text}`);

await mkdir("eval/out", { recursive: true });
const pdfName = basename(input, extname(input));
await writeFile(`eval/out/${pdfName}.chunks.json`, JSON.stringify(chunks, null, 2));
