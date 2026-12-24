import { normalizeForMatch, findQuoteMatch } from "./text.js";

// Find which source lines contain a quote, so the UI can highlight the exact spot.
// lines: [{ text, page, bbox:[x1,y1,x2,y2] }]. Returns { exact, lines[] }.
export function locateQuote(lines, quote) {
  const nq = normalizeForMatch(String(quote || "").replace(/\|/g, " "));
  if (nq.length < 8) return { exact: false, lines: [] };
  const norm = lines.map((l) => normalizeForMatch(l.text.replace(/\|/g, " ")));
  const spans = [];
  let joined = "";
  norm.forEach((t, i) => {
    if (i > 0) joined += " ";
    spans.push([joined.length, joined.length + t.length]);
    joined += t;
  });
  const hitRange = findQuoteMatch(joined, nq);
  if (hitRange) {
    return { exact: true, lines: lines.filter((_, i) => spans[i][0] < hitRange.end && spans[i][1] > hitRange.start) };
  }
  // Fallback: lines sharing most of the quote's distinct words (marked inexact).
  const words = new Set(nq.split(" ").filter((w) => w.length > 3));
  if (words.size === 0) return { exact: false, lines: [] };
  const hit = lines.filter((_, i) => {
    const w = norm[i].split(" ");
    return w.filter((x) => words.has(x)).length >= Math.max(2, Math.ceil(words.size * 0.3));
  });
  return { exact: false, lines: hit };
}
