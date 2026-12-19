// Shared by the extraction scripts: read a PDF with the same pipeline the app uses and return its lines.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfTextItemsToLayoutItems } from "../public/js/core/pdftext.js";
import { groupLines, classifyLines, stripRunningLines, fontProfile } from "../public/js/core/layout.js";

export async function readPdfLines(file) {
  const bytes = await readFile(resolve(file));
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    enableXfa: false,
    disableAutoFetch: true,
    standardFontDataUrl: `${resolve("public/vendor/pdfjs/standard_fonts").replace(/\\/g, "/")}/`,
  }).promise;
  const items = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const content = await (await pdf.getPage(pageNumber)).getTextContent();
    items.push(...pdfTextItemsToLayoutItems(content.items, pageNumber));
  }
  const lines = groupLines(items);
  const classified = classifyLines(stripRunningLines(lines).lines);
  return { pages: pdf.numPages, lines, classified, profile: fontProfile(lines) };
}

// Headings in reading order. Lines that continue a wrapped heading are merged into the heading above them.
export function detectedHeadings(classified) {
  const out = [];
  for (const l of classified) {
    if (l.kind !== "heading") continue;
    const text = l.text.replace(/\s+/g, " ").trim();
    const last = out[out.length - 1];
    if (l.continues && last && last.page === l.page) last.text = `${last.text} ${text}`;
    else out.push({ page: l.page, text, headingBy: l.headingBy || "-" });
  }
  return out;
}
