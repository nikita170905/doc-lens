// Retrieval metrics + seeded bootstrap confidence intervals. Pure functions.
export const recallAtK = (ranked, gold, k) => {
  if (gold.length === 0) return null;
  const top = new Set(ranked.slice(0, k));
  return gold.filter((g) => top.has(g)).length / gold.length;
};

export const reciprocalRank = (ranked, gold) => {
  const g = new Set(gold);
  const i = ranked.findIndex((r) => g.has(r));
  return i < 0 ? 0 : 1 / (i + 1);
};

export const ndcgAtK = (ranked, gold, k) => {
  const g = new Set(gold);
  const dcg = ranked.slice(0, k).reduce((s, r, i) => s + (g.has(r) ? 1 / Math.log2(i + 2) : 0), 0);
  const ideal = Array.from({ length: Math.min(k, g.size) }, (_, i) => 1 / Math.log2(i + 2)).reduce((a, b) => a + b, 0);
  return ideal === 0 ? 0 : dcg / ideal;
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function bootstrapCI(values, { iterations = 2000, alpha = 0.05, seed = 1 } = {}) {
  const v = values.filter((x) => x !== null && Number.isFinite(x));
  if (v.length === 0) return { mean: null, low: null, high: null, n: 0 };
  const rand = mulberry32(seed);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const means = [];
  for (let i = 0; i < iterations; i++) {
    let s = 0;
    for (let j = 0; j < v.length; j++) s += v[Math.floor(rand() * v.length)];
    means.push(s / v.length);
  }
  means.sort((a, b) => a - b);
  return { mean, low: means[Math.floor((alpha / 2) * iterations)], high: means[Math.ceil((1 - alpha / 2) * iterations) - 1], n: v.length };
}
