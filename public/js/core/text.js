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

const LETTER_RE = /\p{L}/u;

// Finds `quote` in normalized `source`, allowing a line-wrap hyphen ("letter- space letter")
// in `source` to match either joined ("architectures") or hyphenated ("pre-trained") in `quote`.
// Never allows a non-wrapped real hyphen ("pre-trained") to match "pretrained".
export function findQuoteMatch(source, quote) {
  if (!quote) return null;
  const direct = source.indexOf(quote);
  if (direct >= 0) return { start: direct, end: direct + quote.length };
  if (!/\p{L}-\s+\p{L}/u.test(source)) return null;
  for (let start = 0; start < source.length; start++) {
    let i = start;
    let j = 0;
    while (i < source.length && j < quote.length) {
      if (source[i] === "-" && i > 0 && LETTER_RE.test(source[i - 1])) {
        let k = i + 1;
        while (k < source.length && source[k] === " ") k++;
        if (k > i + 1 && k < source.length && LETTER_RE.test(source[k])) {
          if (quote[j] === "-") j++;
          i = k;
          continue;
        }
      }
      if (source[i] === quote[j]) { i++; j++; continue; }
      break;
    }
    if (j === quote.length) return { start, end: i };
  }
  return null;
}

export function matchesQuote(source, quote) {
  return findQuoteMatch(normalizeForMatch(source), normalizeForMatch(quote)) !== null;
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
