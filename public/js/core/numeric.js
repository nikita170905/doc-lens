// Deterministic numeric verification: every number in a claim must appear in its evidence.
const SCALES = { thousand: 1e3, k: 1e3, million: 1e6, mm: 1e6, m: 1e6, billion: 1e9, bn: 1e9, b: 1e9 };
const NUM_RE =
  /(\$)?\s?(\(?-?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\)?\s?(%|percent\b|thousand\b|million\b|billion\b|bn\b|mm\b|k\b|m\b|b\b)?/gi;

export function extractNumbers(text) {
  const out = [];
  for (const m of String(text).matchAll(NUM_RE)) {
    const [raw, dollar, sign, int, frac, unit] = m;
    const value = Math.abs(parseFloat(int.replace(/,/g, "") + (frac || "")));
    const u = (unit || "").toLowerCase();
    const percent = u === "%" || u === "percent";
    const scale = SCALES[u] || 1;
    const isYear = !dollar && !frac && !unit && !int.includes(",") && value >= 1900 && value <= 2100;
    out.push({ raw: raw.trim(), value, percent, scale, currency: Boolean(dollar), isYear, negative: sign.includes("-") || sign.includes("(") });
  }
  return out;
}

export function numbersMatch(a, b) {
  if (a.percent !== b.percent) return false;
  const eq = (x, y) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
  return eq(a.value, b.value) || eq(a.value * a.scale, b.value * b.scale);
}

// Returns { ok, checked, missing[] }. A claim with no numbers is trivially ok.
export function verifyNumbers(claimText, evidenceText) {
  const claim = extractNumbers(claimText);
  const evidence = extractNumbers(evidenceText);
  const missing = [];
  for (const c of claim) {
    if (!evidence.some((e) => numbersMatch(c, e))) missing.push(c.raw);
  }
  return { ok: missing.length === 0, checked: claim.length, missing };
}
