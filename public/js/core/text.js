// Pure text helpers shared by the browser and the Worker.
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function stripControl(s) {
  return String(s).replace(CONTROL, "");
}

export function normalizeForMatch(s) {
  return String(s)
    .normalize("NFKC")
    .replace(ZERO_WIDTH, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Tokenizer that keeps financial tokens intact: r&d, $4.5b, 12.5%, 10-k/a, 1a.
export function tokenize(text) {
  const out = [];
  const cleaned = normalizeForMatch(text).replace(/[()[\]{};:"!?<>|*=+~^`\\]/g, " ");
  for (const raw of cleaned.split(" ")) {
    let t = raw.replace(/^[.,'\-/]+/, "").replace(/[.,'\-/]+$/, "").replace(/'s$/, "");
    if (!t) continue;
    out.push(t);
    if (t.includes(",") && /\d/.test(t)) out.push(t.replace(/,/g, ""));
  }
  return out;
}
