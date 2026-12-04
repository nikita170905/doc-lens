import { readFile, mkdir, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfTextItemsToLayoutItems } from "../public/js/core/pdftext.js";
import { groupLines, buildChunks, classifyLines } from "../public/js/core/layout.js";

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
const headings = classifyLines(lines).filter((line) => line.kind === "heading").slice(0, 10);
const tableRows = chunks.filter((chunk) => chunk.type === "table_row").slice(0, 5);
const textChunks = chunks.filter((chunk) => chunk.type === "text").slice(0, 3);

console.log(`Page count: ${pdf.numPages}`);
console.log(`Line count: ${lines.length}`);
console.log(`Chunk counts: ${Object.entries(counts).map(([type, count]) => `${type}=${count}`).join(", ")}`);
console.log("Headings:");
for (const heading of headings) console.log(`- ${heading.text}`);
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
