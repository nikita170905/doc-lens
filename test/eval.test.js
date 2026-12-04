import test from "node:test";
import assert from "node:assert/strict";
import { checkHit, relevantChunkIds, recallForItem, unreachableAnswerableItemIds, formatMarkdownTable } from "../eval/eval-core.js";
import { normalizedQuoteAppears } from "../eval/validate-gold.mjs";
import { recallAtK, reciprocalRank } from "../eval/metrics.js";

test("retrieval hit requires matching page and normalized quote", () => {
  const item = { doc: "source.pdf", gold: { page: 2, quote: "2.5% per MONTH" } };
  assert.equal(checkHit({ docId: "source.pdf", page: 2, text: "The charge is 2.5% per month." }, item).hit, true);
  assert.equal(checkHit({ docId: "source.pdf", page: 1, text: "The charge is 2.5% per month." }, item).hit, false);
  assert.equal(checkHit({ docId: "source.pdf", page: 2, text: "A different sentence." }, item).hit, false);
});

test("retrieval hit requires the same document", () => {
  const item = { doc: "source-a.pdf", gold: { page: 2, quote: "2.5% per month" } };
  assert.equal(checkHit({ docId: "source-b.pdf", page: 2, text: "The charge is 2.5% per month." }, item).hit, false);
  assert.equal(checkHit({ docId: "source-a.pdf", page: 2, text: "The charge is 2.5% per month." }, item).hit, true);
});

test("relevant chunks include the top-level gold document for reciprocal rank", () => {
  const item = { doc: "x.pdf", gold: { page: 5, quote: "Exact evidence quote." } };
  const chunk = { id: "x.pdf:1", docId: "x.pdf", page: 5, text: "Text with Exact evidence quote. included." };
  const rankOne = [chunk];
  const rankOneRelevant = relevantChunkIds(item, rankOne);
  assert.notEqual(rankOneRelevant.length, 0);
  assert.equal(reciprocalRank(rankOne.map((candidate) => candidate.id), rankOneRelevant), 1);

  const ranked = [{ id: "other:1" }, chunk];
  const relevant = relevantChunkIds(item, ranked);
  assert.notEqual(relevant.length, 0);
  assert.equal(reciprocalRank(ranked.map((candidate) => candidate.id), relevant), 0.5);
});

test("answerable items with no relevant chunks count as recall zero at every k", () => {
  const item = { id: "unreachable", answerable: true, doc: "x.pdf", gold: { page: 5, quote: "Missing evidence." } };
  const relevant = relevantChunkIds(item, []);
  assert.deepEqual(relevant, []);
  for (const k of [1, 3, 5]) {
    assert.equal(recallForItem(["x.pdf:1"], relevant, k), 0);
    assert.equal(recallAtK(["x.pdf:1"], relevant, k), null);
  }
});

test("unreachable item helper returns answerable ids with no full-index match", () => {
  const reachable = { id: "reachable", answerable: true, doc: "x.pdf", gold: { page: 5, quote: "Evidence." } };
  const unreachable = { id: "unreachable", answerable: true, doc: "x.pdf", gold: { page: 5, quote: "Missing evidence." } };
  const unanswerable = { id: "unanswerable", answerable: false, doc: "x.pdf", gold: { page: null, quote: "TO_FILL" } };
  const records = [reachable, unreachable, unanswerable].map((item) => ({ item, ranked: [] }));
  const chunks = [{ id: "x.pdf:1", docId: "x.pdf", page: 5, text: "Evidence." }];
  assert.deepEqual(unreachableAnswerableItemIds(records, chunks), ["unreachable"]);
});

test("quote matching normalizes text", () => {
  assert.equal(normalizedQuoteAppears("A—B", "A-B"), true);
});

test("Markdown table formatting is deterministic", () => {
  const table = formatMarkdownTable([{ config: "dense", recallAt1: "0.500", recallAt3: "0.600", recallAt5: "0.700", mrr: "0.550", ndcgAt5: "0.580" }]);
  assert.match(table, /^\| Config \|/);
  assert.match(table, /\| dense \| 0\.500 \| 0\.600 \| 0\.700 \| 0\.550 \| 0\.580 \|$/m);
});
