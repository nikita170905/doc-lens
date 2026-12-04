import test from "node:test";
import assert from "node:assert/strict";
import { locateQuote } from "../public/js/core/anchors.js";

test("locateQuote matches table quotes whose pipe separators represent spaces", () => {
  const lines = [{
    text: "Premium Savings  1,200  1,000",
    page: 1,
    bbox: [10, 20, 200, 30],
  }];
  const result = locateQuote(lines, "Premium Savings | 1,200 | 1,000");
  assert.equal(result.exact, true);
  assert.deepEqual(result.lines, lines);
});
