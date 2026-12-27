import test from "node:test";
import assert from "node:assert/strict";
import { tokenize, normalizeForMatch } from "../public/js/core/text.js";
import { BM25 } from "../public/js/core/bm25.js";
import { rrf } from "../public/js/core/fusion.js";
import { verifyNumbers, extractNumbers } from "../public/js/core/numeric.js";
import { locateQuote } from "../public/js/core/anchors.js";
import { recallAtK, reciprocalRank, ndcgAtK, bootstrapCI } from "../eval/metrics.js";

test("tokenizer keeps financial tokens intact", () => {
  assert.deepEqual(tokenize("R&D expense was $4.5B (12.5%)."), ["r&d", "expense", "was", "$4.5b", "12.5%"]);
  assert.ok(tokenize("See Item 1A.").includes("1a"));
  assert.ok(tokenize("10-K/A filing").includes("10-k/a"));
  assert.ok(tokenize("revenue 4,540").includes("4540"));
  assert.ok(tokenize("Tesla's growth").includes("tesla"));
});

test("normalizeForMatch folds quotes, dashes, zero-width and case", () => {
  assert.equal(normalizeForMatch("  \u201CHello\u201D\u2014World\u200B  "), '"hello"-world');
});

test("quote matching handles line-wrap hyphens as both joined and hyphenated forms without breaking real hyphens", () => {
  assert.equal(normalizeForMatch("pre- trained model"), "pre- trained model");
  assert.equal(normalizeForMatch("pre-trained model"), "pre-trained model");
  assert.equal(normalizeForMatch("alpha - beta"), "alpha - beta");
  assert.equal(normalizeForMatch("10- year term"), "10- year term");
  const lines = [
    { text: "bidirectional architec-", page: 1, bbox: [0, 0, 1, 1] },
    { text: "tures using pre-", page: 1, bbox: [0, 2, 1, 3] },
    { text: "trained weights.", page: 1, bbox: [0, 4, 1, 5] },
  ];
  const hit = locateQuote(lines, "bidirectional architectures using pre-trained weights");
  assert.equal(hit.exact, true);
  assert.equal(hit.lines.length, 3);
  const onlyRealHyphen = locateQuote(lines.slice(1), "using pre-trained weights");
  assert.equal(onlyRealHyphen.exact, true);
  assert.equal(onlyRealHyphen.lines.length, 2);
  const joinedOnly = locateQuote(lines.slice(0, 2), "bidirectional architectures");
  assert.equal(joinedOnly.exact, true);
  assert.equal(joinedOnly.lines.length, 2);
});

test("BM25 ranks exact-term documents first and respects filters", () => {
  const bm = new BM25();
  bm.add("a", tokenize("research and development expenses increased"));
  bm.add("b", tokenize("R&D expense table row 2024 2023"));
  bm.add("c", tokenize("unrelated shipping logistics paragraph"));
  assert.equal(bm.search(tokenize("R&D"), 3)[0].id, "b");
  assert.equal(bm.search(tokenize("shipping"), 3).length, 1);
  assert.equal(bm.search(tokenize("expenses expense"), 3, (id) => id !== "a").every((r) => r.id !== "a"), true);
  assert.deepEqual(new BM25().search(["x"]), []);
});

test("RRF fuses lists deterministically", () => {
  const out = rrf([["a", "b", "c"], ["b", "a", "d"]]);
  assert.deepEqual(out.map((r) => r.id).slice(0, 2).sort(), ["a", "b"]);
  assert.equal(out.length, 4);
  assert.deepEqual(rrf([["a"], ["a"]], 60)[0].score, 2 / 61);
});

test("numeric verifier accepts matching numbers and flags invented ones", () => {
  const ev = "Research and development expense was $4,540 million, or 4.0% of revenue, in 2024 versus $3,969 million in 2023.";
  assert.equal(verifyNumbers("R&D was $4,540 million, 4.0% of revenue in 2024.", ev).ok, true);
  const bad = verifyNumbers("R&D was 4.9% of revenue in 2024.", ev);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.missing, ["4.9%"]);
  assert.equal(verifyNumbers("It grew a lot.", ev).ok, true);
  assert.equal(verifyNumbers("It was $4.54 billion.", ev).ok, true, "scale-equivalent figures match");
  assert.equal(verifyNumbers("It was 4.0.", ev).ok, false, "a percent in evidence is not a bare number");
});

test("extractNumbers marks years and handles accounting negatives", () => {
  const n = extractNumbers("FY2024 loss of (1,200) in 2023");
  assert.ok(n.some((x) => x.isYear && x.value === 2023));
  assert.ok(n.some((x) => x.negative && x.value === 1200));
});

test("locateQuote finds exact lines and flags fuzzy matches", () => {
  const lines = [
    { text: "Item 7. Results of Operations", page: 47, bbox: [0, 0, 1, 1] },
    { text: "Research and development expenses", page: 47, bbox: [0, 2, 1, 3] },
    { text: "increased 14% year over year.", page: 47, bbox: [0, 4, 1, 5] },
  ];
  const exact = locateQuote(lines, "development expenses increased 14%");
  assert.equal(exact.exact, true);
  assert.equal(exact.lines.length, 2);
  assert.equal(locateQuote(lines, "x").lines.length, 0);
  assert.equal(locateQuote(lines, "expenses rose sharply in the period").exact, false);
});

test("retrieval metrics", () => {
  assert.equal(recallAtK(["a", "b", "c"], ["b", "z"], 2), 0.5);
  assert.equal(recallAtK(["a"], [], 5), null);
  assert.equal(reciprocalRank(["x", "y", "b"], ["b"]), 1 / 3);
  assert.equal(ndcgAtK(["b", "a"], ["b"], 2), 1);
  const ci = bootstrapCI([1, 0, 1, 1, 0, 1, 1, 1, 0, 1], { seed: 7 });
  assert.ok(ci.low <= ci.mean && ci.mean <= ci.high && ci.n === 10);
  assert.deepEqual(bootstrapCI([]), { mean: null, low: null, high: null, n: 0 });
});

import { assessClaim } from "../public/js/core/verify.js";
test("assessClaim grades quote and numbers independently", () => {
  const ev = ["R&D expense was $4,540 million, or 4.0% of revenue, in 2024."];
  const q = "R&D expense was $4,540 million";
  assert.equal(assessClaim({ text: "R&D was $4,540 million.", quote: q }, ev).status, "supported");
  const wrongNum = assessClaim({ text: "R&D was $4,900 million.", quote: q }, ev);
  assert.equal(wrongNum.status, "partial");
  assert.match(wrongNum.reason, /4,900/);
  assert.equal(assessClaim({ text: "R&D was $4,540 million.", quote: "totally invented wording here" }, ev).status, "partial");
  assert.equal(assessClaim({ text: "R&D was $4,900 million.", quote: "invented wording here" }, ev).status, "unsupported");
  assert.equal(assessClaim({ text: "Spending rose.", quote: "invented wording here" }, ev).status, "unsupported");
  assert.equal(assessClaim({ text: "Spending rose.", quote: q }, ev).status, "supported");
});

test("assessClaim matches table quotes with pipe separators folded to spaces", () => {
  const ev = ["Revenue | $ 4,540 | $ 3,969"];
  const res = assessClaim({ text: "Revenue was $4,540.", quote: "Revenue $ 4,540" }, ev);
  assert.equal(res.quoteOk, true);
  assert.equal(res.status, "supported");
});
