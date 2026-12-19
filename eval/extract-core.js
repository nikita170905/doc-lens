// Pure helpers for evaluating extraction (headings), separate from retrieval.
// Label file lines look like:  Y | p4 | font | Item text      (Y = real heading, N = not a heading, ? = not labelled yet)

const MARKS = new Set(["Y", "N", "?"]);

export function normalizeLabelText(text) {
  return String(text).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 60).trim();
}

export const labelKey = (page, text) => `${page}|${normalizeLabelText(text)}`;

export function formatCandidate({ mark = "?", page, signal = "-", text }) {
  return `${mark} | p${page} | ${signal} | ${String(text).replace(/\s+/g, " ").trim()}`;
}

export function parseLabels(text) {
  const labels = new Map();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([YyNn?])\s*\|\s*p(\d+)\s*\|\s*([^|]*?)\s*\|\s*(.*)$/);
    if (!match) continue;
    const mark = match[1].toUpperCase();
    if (!MARKS.has(mark)) continue;
    const page = Number(match[2]);
    labels.set(labelKey(page, match[4]), { mark, page, signal: match[3], text: match[4] });
  }
  return labels;
}

// Find the label for a detected heading: exact key first, then a prefix match on the same page (a heading that
// wraps onto several lines is detected as one text, while a label may hold only its first line). Short texts
// only match exactly.
const MIN_PREFIX_CHARS = 8;
function findLabel(labels, page, text) {
  const key = labelKey(page, text);
  if (labels.has(key)) return [key, labels.get(key)];
  const norm = normalizeLabelText(text);
  if (norm.length < MIN_PREFIX_CHARS) return null;
  for (const [k, label] of labels) {
    if (label.page !== page) continue;
    const other = normalizeLabelText(label.text);
    if (other.length >= MIN_PREFIX_CHARS && (norm.startsWith(other) || other.startsWith(norm))) return [k, label];
  }
  return null;
}

export function mergeLabels(candidates, labels) {
  return candidates.map((c) => ({ ...c, mark: findLabel(labels, c.page, c.text)?.[1].mark ?? "?" }));
}

// detected: [{ page, text, headingBy }]; labels: Map from parseLabels.
export function extractMetrics(detected, labels) {
  const matchedKeys = new Set();
  const bySignal = {};
  const falsePositives = [];
  let truePositive = 0;
  let falsePositive = 0;
  let unlabelledDetected = 0;
  for (const d of detected) {
    const found = findLabel(labels, d.page, d.text);
    if (!found || found[1].mark === "?") { unlabelledDetected += 1; continue; }
    matchedKeys.add(found[0]);
    const signal = d.headingBy || "-";
    bySignal[signal] ||= { truePositive: 0, falsePositive: 0 };
    if (found[1].mark === "Y") { truePositive += 1; bySignal[signal].truePositive += 1; }
    else { falsePositive += 1; bySignal[signal].falsePositive += 1; falsePositives.push(d); }
  }
  const yes = [...labels.entries()].filter(([, l]) => l.mark === "Y");
  const missed = yes.filter(([key]) => !matchedKeys.has(key)).map(([, l]) => l);
  const labelledDetected = truePositive + falsePositive;
  return {
    truePositive,
    falsePositive,
    precision: labelledDetected ? truePositive / labelledDetected : null,
    labelledYes: yes.length,
    recall: yes.length ? (yes.length - missed.length) / yes.length : null,
    missed,
    falsePositives,
    unlabelledDetected,
    bySignal,
  };
}

// Skipped numbers between two seen two-level numbers of the same group (for example 3.19 then 3.22 gives 3.20, 3.21).
// A cheap hint of headings the detector missed. Only gaps of 1 to 5 numbers are reported.
export function numberingGaps(texts) {
  const groups = new Map();
  for (const text of texts) {
    const match = String(text).trim().match(/^(\d{1,3})\.(\d{1,3})(?!\.?\d)(?=[\s.):A-Za-z\u00C0-\uFFFF])/u);
    if (!match) continue;
    if (!groups.has(match[1])) groups.set(match[1], new Set());
    groups.get(match[1]).add(Number(match[2]));
  }
  const gaps = [];
  for (const [group, seen] of [...groups.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const sorted = [...seen].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i += 1) {
      const jump = sorted[i] - sorted[i - 1];
      if (jump > 1 && jump <= 6) for (let n = sorted[i - 1] + 1; n < sorted[i]; n += 1) gaps.push(`${group}.${n}`);
    }
  }
  return gaps;
}
