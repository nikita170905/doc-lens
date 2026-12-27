// Deterministic numeric verification: every number in a claim must appear in its evidence.
const SCALES = { thousand: 1e3, k: 1e3, lakh: 1e5, lakhs: 1e5, million: 1e6, mm: 1e6, m: 1e6, crore: 1e7, crores: 1e7, billion: 1e9, bn: 1e9, b: 1e9 };
const CURRENCY_UNIT = { $: "$", "€": "€", "£": "£", "₹": "₹", rs: "₹", "rs.": "₹" };
const NUM_RE =
  /(\(?[-\u2212]?)(\$|\u20AC|\u00A3|\u20B9|rs\.?(?=\s|\d))?\s?(\(?[-\u2212]?)(\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\)?\s?(%|percent\b|thousand\b|lakhs?\b|million\b|crores?\b|billion\b|bn\b|mm\b|k\b|m\b|b\b)?/gi;

export function extractNumbers(text) {
  const s = String(text);
  const out = [];
  for (const m of s.matchAll(NUM_RE)) {
    const [raw, signBefore, cur, signAfter, int, frac, unit] = m;
    const value = Math.abs(parseFloat(int.replace(/,/g, "") + (frac || "")));
    const u = (unit || "").toLowerCase();
    const percent = u === "%" || u === "percent";
    const scale = SCALES[u] || 1;
    const currencyUnit = cur ? (CURRENCY_UNIT[cur.toLowerCase()] || cur) : null;
    const sign = `${signBefore || ""}${signAfter || ""}`;
    const isYear = !currencyUnit && !frac && !unit && !int.includes(",") && value >= 1900 && value <= 2100;
    const before = m.index > 0 ? s[m.index - 1] : "";
    const leadingMinus = (signBefore === "-" || signBefore === "\u2212") && !/[\p{L}\p{N}]/u.test(before);
    const innerMinus = signAfter === "-" || signAfter === "\u2212";
    const explicitMinus = leadingMinus || innerMinus;
    const hasBrackets = sign.includes("(");
    const negative = explicitMinus || hasBrackets;
    out.push({ raw: raw.trim(), value, percent, scale, currency: Boolean(currencyUnit), currencyUnit, isYear, negative, explicitMinus, hasBrackets });
  }
  return out;
}

export function numbersMatch(a, b) {
  if (a.percent !== b.percent) return false;
  if (a.negative && !b.negative) return false;
  if (!a.negative && !a.hasBrackets && b.explicitMinus) return false;
  if (a.currencyUnit && b.currencyUnit && a.currencyUnit !== b.currencyUnit) return false;
  const eq = (x, y) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
  if (a.scale !== 1 && b.scale !== 1) return eq(a.value * a.scale, b.value * b.scale);
  return eq(a.value, b.value) || eq(a.value * a.scale, b.value * b.scale);
}

// Returns { ok, checked, missing[] }. A claim with no numbers is trivially ok.
export function verifyNumbers(claimText, evidenceText) {
  const claim = extractNumbers(claimText).map((n) => ({ ...n, negative: n.explicitMinus }));
  const evidence = extractNumbers(evidenceText);
  const missing = [];
  for (const c of claim) {
    if (!evidence.some((e) => numbersMatch(c, e))) missing.push(c.raw);
  }
  return { ok: missing.length === 0, checked: claim.length, missing };
}
