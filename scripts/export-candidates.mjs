// Write a checklist of heading candidates for a PDF so a person can mark each line Y (real heading) or N.
// Usage: node scripts/export-candidates.mjs <file.pdf> [--labels existing-labels.txt] [--out checklist.txt]
// Lines already known from --labels are pre-filled; the rest are "?". Detected headings come first, then
// "missed?" lines: text lines that look like headings (short, capitalised, not a sentence) but were not detected.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import { readPdfLines, detectedHeadings } from "./read-pdf.mjs";
import { formatCandidate, mergeLabels, parseLabels, numberingGaps } from "../eval/extract-core.js";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
if (!file) { console.error("Usage: node scripts/export-candidates.mjs <file.pdf> [--labels file] [--out file]"); process.exit(1); }
const out = option("--out") || `eval/extract/${basename(file, extname(file))}.labels.txt`;
const known = option("--labels") ? parseLabels(await readFile(option("--labels"), "utf8")) : new Map();

const { classified, profile, pages } = await readPdfLines(file);
const detected = detectedHeadings(classified).map((d) => ({ page: d.page, signal: d.headingBy, text: d.text }));
const seen = new Set(detected.map((d) => `${d.page}|${d.text}`));

const wordsOf = (t) => t.split(/\s+/).filter(Boolean).length;
const allCaps = (t) => /\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t);
const missed = [];
classified.forEach((l, i) => {
  if (l.kind !== "text") return;
  const text = l.text.replace(/\s+/g, " ").trim();
  if (text.length < 3 || text.length > 80 || wordsOf(text) > 10 || seen.has(`${l.page}|${text}`)) return;
  if (!/^[\p{Lu}\d]/u.test(text) || /[.,;]$/.test(text)) return;
  const next = classified[i + 1];
  if (next && next.page === l.page && /^\p{Ll}/u.test(next.text.trim())) return;
  const reasons = [];
  if (l.font && profile.bodyFont && l.font !== profile.bodyFont) reasons.push("font");
  if (allCaps(text)) reasons.push("caps");
  if (/^\d{1,3}(?:\.\d{1,3})*[.)]?\s/.test(text)) reasons.push("numbered");
  if (!reasons.length) return;
  missed.push({ page: l.page, signal: `missed?:${reasons.join("+")}`, text });
});

const candidates = mergeLabels([...detected, ...missed.slice(0, 80)], known);
const gaps = numberingGaps(detected.map((d) => d.text));
const header = [
  `# Heading labels for ${basename(file)} (${pages} pages). Format:  MARK | pPAGE | SIGNAL | TEXT`,
  "# Replace every ? with Y (this line is a real heading a reader would navigate by) or N (it is not).",
  "# Detected lines come first; 'missed?' lines were NOT detected: mark Y only if they really are headings.",
  "# Table-of-contents entries, cover-page lines, running titles and wrapped sentence pieces are N.",
  gaps.length ? `# Numbering gaps (possible missed headings): ${gaps.join(", ")}` : "# Numbering gaps: none",
  "",
];
await mkdir(dirname(out), { recursive: true });
await writeFile(out, `${[...header, ...candidates.map(formatCandidate)].join("\n")}\n`, "utf8");
const unmarked = candidates.filter((c) => c.mark === "?").length;
console.log(`Wrote ${out}: ${detected.length} detected, ${Math.min(missed.length, 80)} possible missed, ${unmarked} still marked ?`);
