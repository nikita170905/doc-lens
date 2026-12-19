// Score heading detection against a label file.
// Usage: node eval/extract-eval.mjs <file.pdf> <labels.txt>
import { readFile } from "node:fs/promises";
import { readPdfLines, detectedHeadings } from "../scripts/read-pdf.mjs";
import { parseLabels, extractMetrics, numberingGaps } from "./extract-core.js";

const [file, labelFile] = process.argv.slice(2);
if (!file || !labelFile) { console.error("Usage: node eval/extract-eval.mjs <file.pdf> <labels.txt>"); process.exit(1); }
const labels = parseLabels(await readFile(labelFile, "utf8"));
const { classified } = await readPdfLines(file);
const detected = detectedHeadings(classified);
const m = extractMetrics(detected, labels);
const pct = (v) => (v === null ? "n/a" : `${(100 * v).toFixed(1)}%`);
console.log(`Headings detected: ${detected.length}; labelled Y: ${m.labelledYes}; detected but not yet labelled: ${m.unlabelledDetected}`);
console.log(`Precision (labelled detections that are real): ${pct(m.precision)}  (${m.truePositive} right, ${m.falsePositive} wrong)`);
console.log(`Recall (labelled real headings that were detected): ${pct(m.recall)}  (${m.missed.length} missed)`);
console.log("Per signal:");
for (const [signal, v] of Object.entries(m.bySignal)) console.log(`- ${signal}: ${v.truePositive} right, ${v.falsePositive} wrong`);
console.log("Wrong detections:");
for (const d of m.falsePositives.slice(0, 40)) console.log(`- p${d.page} ${d.headingBy} | ${d.text.slice(0, 90)}`);
console.log("Missed real headings:");
for (const d of m.missed.slice(0, 40)) console.log(`- p${d.page} | ${d.text.slice(0, 90)}`);
const gaps = numberingGaps(detected.map((d) => d.text));
console.log(`Numbering gaps (possible missed numbered headings): ${gaps.length ? gaps.join(", ") : "none"}`);
if (m.unlabelledDetected) console.log("Note: precision only counts lines you have marked Y or N.");
