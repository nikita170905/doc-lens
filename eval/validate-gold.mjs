import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { normalizeForMatch } from "../public/js/core/text.js";
import { pdfTextItemsToLayoutItems } from "../public/js/core/pdftext.js";
import { groupLines } from "../public/js/core/layout.js";

export function normalizedQuoteAppears(text, quote) {
  const normalizedText = normalizeForMatch(text);
  const normalizedQuote = normalizeForMatch(quote);
  return normalizedQuote.length > 0 && normalizedText.includes(normalizedQuote);
}

export function goldEvidenceEntries(item) {
  if (!item?.answerable) return [];
  const entries = [];
  if (Number.isInteger(item.gold?.page) && typeof item.gold?.quote === "string") {
    entries.push({ page: item.gold.page, quote: item.gold.quote, primary: true });
  }
  if (Array.isArray(item.gold?.valid_pages)) {
    for (const entry of item.gold.valid_pages) {
      entries.push({ page: entry.page, quote: entry.quote, primary: false });
    }
  }
  return entries;
}

async function extractPageTexts(pdfPath) {
  const bytes = await readFile(pdfPath);
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    enableXfa: false,
    disableAutoFetch: true,
    standardFontDataUrl: `${resolve("public/vendor/pdfjs/standard_fonts").replace(/\\/g, "/")}/`,
  }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const items = pdfTextItemsToLayoutItems(content.items, pageNumber);
    const lines = groupLines(items);
    pages.push(lines.map((line) => line.text).join(" "));
  }
  return pages;
}

async function main() {
  const goldDir = resolve("eval/gold");
  const corpusDir = resolve("eval/corpus");
  const goldFiles = (await readdir(goldDir)).filter((name) => name.endsWith(".jsonl")).sort();
  const pagesByDoc = new Map();
  let passed = 0;
  let failed = 0;
  for (const goldFile of goldFiles) {
    console.log(`Gold file: ${goldFile}`);
    const raw = await readFile(resolve(goldDir, goldFile), "utf8");
    const lines = raw.split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      const item = JSON.parse(line);
      if (!item.answerable) {
        console.log(`SKIP ${item.id}: unanswerable item`);
        continue;
      }
      if (!pagesByDoc.has(item.doc)) {
        pagesByDoc.set(item.doc, await extractPageTexts(resolve(corpusDir, item.doc)));
      }
      const pages = pagesByDoc.get(item.doc);
      const evidence = goldEvidenceEntries(item);
      const seenPages = new Set();
      for (const entry of evidence) {
        const pageNumber = entry.page;
        const label = entry.primary ? "primary" : "additional";
        const duplicate = seenPages.has(pageNumber);
        seenPages.add(pageNumber);
        const pageText = Number.isInteger(pageNumber) ? (pages[pageNumber - 1] || "") : "";
        const pass = !duplicate
          && pageNumber >= 1
          && pageNumber <= pages.length
          && entry.quote !== "TO_FILL"
          && normalizedQuoteAppears(pageText, entry.quote);
        if (pass) passed += 1;
        else failed += 1;
        console.log(`${pass ? "PASS" : "FAIL"} ${item.id} (${label}): ${item.doc} ${pageNumber}:${entry.quote}`);
      }
      if (evidence.length === 0) {
        failed += 1;
        console.log(`FAIL ${item.id}: answerable item has no valid evidence entries`);
      }
    }
  }
  console.log(`Gold evidence validation: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) await main();
