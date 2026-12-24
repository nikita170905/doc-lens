import test from "node:test";
import assert from "node:assert/strict";
import { highlightVerticalExtent, highlightPercentRect } from "../public/js/core/highlight.js";

test("highlight vertical extent spans below and above the text baseline", () => {
  const [bottom, top] = highlightVerticalExtent(100, 10);
  assert.equal(bottom, 98);
  assert.equal(top, 108.5);
  assert.equal(top - bottom, 10.5);
});

test("highlightPercentRect converts viewport coordinates to percentages that scale with CSS canvas size", () => {
  const rect = highlightPercentRect(180, 420, 300, 430, 360, 500);
  assert.deepEqual(rect, {
    left: "50%",
    top: "84%",
    width: "33.33333333333333%",
    height: "2%",
  });
  const reversed = highlightPercentRect(300, 430, 180, 420, 360, 500);
  assert.deepEqual(reversed, rect);
});
