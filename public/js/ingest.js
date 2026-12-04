import { groupLines, buildChunks } from "./core/layout.js";
import { pdfTextItemsToLayoutItems } from "./core/pdftext.js";
import { stripControl } from "./core/text.js";
import { INGEST } from "./config.js";

export class UserError extends Error {}

// Parses a PDF entirely in the browser. Nothing is uploaded.
export async function loadPdf(file, docId, onProgress) {
  if (file.size > INGEST.maxBytes) throw new UserError(`This file is larger than ${INGEST.maxBytes / 1048576} MB.`);
  const buf = await file.arrayBuffer();
  const magic = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(5, buf.byteLength)));
  if (magic !== "%PDF-") throw new UserError("This file isn't a readable PDF.");

  const pdfjs = await import("/vendor/pdfjs/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, enableXfa: false, disableAutoFetch: true, standardFontDataUrl: "/vendor/pdfjs/standard_fonts/" }).promise;
  } catch (e) {
    if (e && e.name === "PasswordException") throw new UserError("This PDF is password-protected. Remove the password and add it again.");
    throw new UserError("This file isn't a readable PDF.");
  }
  if (pdf.numPages > INGEST.maxPages) throw new UserError(`This PDF has more than ${INGEST.maxPages} pages.`);

  const items = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress(`Reading page ${p} of ${pdf.numPages}`);
    const content = await (await pdf.getPage(p)).getTextContent();
    items.push(...pdfTextItemsToLayoutItems(content.items, p));
  }
  const title = stripControl(file.name).replace(/\.pdf$/i, "").slice(0, 80) || "Document";
  const chunks = buildChunks({ docId, docTitle: title, lines: groupLines(items) });
  if (chunks.length === 0) throw new UserError("No selectable text found. Scanned PDFs aren't supported yet.");
  return { pdf, chunks, title, pages: pdf.numPages };
}
