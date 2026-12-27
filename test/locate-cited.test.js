import test from "node:test";
import assert from "node:assert/strict";
import { locateInCitedChunks } from "../public/js/ask.js";

const chunk = (id, page, text) => ({
  id,
  docId: "d1",
  page,
  lines: [{ text, page, bbox: [0, 0, 100, 10], fontSize: 10 }],
});

test("locateInCitedChunks finds an exact quote in a non-primary cited chunk", () => {
  const c1 = chunk("d1:1", 2, "Background overview of the policy terms.");
  const c2 = chunk("d1:2", 7, "The late fee is 2.5% per month on overdue balances.");
  const res = locateInCitedChunks([c1, c2], "late fee is 2.5% per month");
  assert.equal(res.chunk.id, "d1:2");
  assert.equal(res.exact, true);
  assert.equal(res.highlight.length, 1);
});

test("locateInCitedChunks prefers an exact match in a later chunk over an approximate match in the first", () => {
  const c1 = chunk("d1:1", 2, "The late fee applies to overdue balances every month.");
  const c2 = chunk("d1:2", 9, "The late fee is 2.5% per month on overdue balances.");
  const res = locateInCitedChunks([c1, c2], "late fee is 2.5% per month");
  assert.equal(res.chunk.id, "d1:2");
  assert.equal(res.exact, true);
});

test("locateInCitedChunks falls back to the primary chunk marked approximate when no chunk matches", () => {
  const c1 = chunk("d1:1", 2, "Completely unrelated sentence.");
  const c2 = chunk("d1:2", 3, "Another unrelated sentence.");
  const res = locateInCitedChunks([c1, c2], "nonexistent phrasing here");
  assert.equal(res.chunk.id, "d1:1");
  assert.equal(res.exact, false);
  assert.equal(res.highlight.length, 1);
});
