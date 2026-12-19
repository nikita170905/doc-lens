import test from "node:test";
import assert from "node:assert/strict";
import { bestRanks, compareRanks, decodeText } from "../eval/compare-debug.mjs";

const run = (rows) => rows.map(([id, ranks]) => [`[debug] item id=${id} gold.doc="d" gold.page=1 quote="q"`, ...ranks.map(([r, ok]) => `[debug] rank=${r} chunk.doc="d" page=1 text="x" docOk=${ok} pageOk=${ok} quoteOk=${ok}`)].join("\n")).join("\n");

test("bestRanks takes the first rank where document, page and quote all match", () => {
  const map = bestRanks(run([["a-1", [[1, false], [2, true], [3, true]]], ["a-2", [[1, false]]]]));
  assert.equal(map.get("a-1"), 2);
  assert.equal(map.get("a-2"), null);
});

test("compareRanks reports lost, gained and moved items and ignores unchanged ones", () => {
  const before = bestRanks(run([["a-1", [[2, true]]], ["a-2", [[7, true]]], ["a-3", [[1, true]]], ["a-4", [[1, true]]]]));
  const after = bestRanks(run([["a-1", [[6, true]]], ["a-2", [[3, true]]], ["a-3", [[2, true]]], ["a-4", [[1, true]]]]));
  const by = Object.fromEntries(compareRanks(before, after).map((r) => [r.id, r.change]));
  assert.deepEqual(by, { "a-1": "LOST from top 5", "a-2": "GAINED in top 5", "a-3": "rank moved", "a-4": "same" });
});

test("decodeText reads UTF-16 files written by PowerShell redirection", () => {
  assert.equal(decodeText(Buffer.from("\uFEFFhello", "utf16le")), "hello");
  assert.equal(decodeText(Buffer.from("\uFEFFhello", "utf8")), "hello");
});
