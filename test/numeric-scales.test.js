import test from "node:test";
import assert from "node:assert/strict";
import { verifyNumbers, extractNumbers } from "../public/js/core/numeric.js";

const ok = (claim, evidence) => verifyNumbers(claim, evidence).ok;

test("Indian digit grouping is one number", () => {
  assert.deepEqual(extractNumbers("paid 1,50,000 in total").map((n) => n.value), [150000]);
});
test("lakh and crore scale to plain figures", () => {
  assert.equal(ok("The limit is 5 lakh.", "The limit is 5,00,000."), true);
  assert.equal(ok("The limit is 2.5 crores.", "The limit is 2,50,00,000."), true);
  assert.equal(ok("The limit is 100 lakhs.", "The limit is 1 crore."), true);
});
test("different explicit scales never match", () => {
  assert.equal(ok("It was 5 million.", "It was 5 billion."), false);
  assert.equal(ok("It was 5 lakh.", "It was 5 crore."), false);
});
test("a bare figure still matches, for tables that state units in the header", () => {
  assert.equal(ok("Revenue was 4,540 million.", "Revenue 4,540"), true);
});
