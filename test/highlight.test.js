import test from "node:test";
import assert from "node:assert/strict";
import { highlightVerticalExtent } from "../public/js/core/highlight.js";

test("highlight vertical extent spans below and above the text baseline", () => {
  const [bottom, top] = highlightVerticalExtent(100, 10);
  assert.equal(bottom, 98);
  assert.equal(top, 108.5);
  assert.equal(top - bottom, 10.5);
});
