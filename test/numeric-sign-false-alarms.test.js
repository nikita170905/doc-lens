import test from "node:test";
import assert from "node:assert/strict";
import { verifyNumbers } from "../public/js/core/numeric.js";

const ok = (claim, evidence) => verifyNumbers(claim, evidence).ok;

test("a range hyphen is not a minus sign", () => {
  assert.equal(ok("The range is 10-20 days.", "The range is 10 to 20 days."), true);
  assert.equal(ok("Sales for FY2023-24 rose.", "Sales for FY 2023 and 24."), true);
});
test("brackets in claim prose are not a minus sign", () => {
  assert.equal(ok("See clause (3).", "See clause 3."), true);
  assert.equal(ok("BERT used more text (800M words).", "It used 800M words."), true);
});
test("an unsigned claim can describe an accounting negative", () => {
  assert.equal(ok("The loss was $50.", "Net result: $(50)"), true);
});
test("an explicitly negative claim needs negative evidence", () => {
  assert.equal(ok("The change was -5%.", "The change was 5%."), false);
  assert.equal(ok("The change was -5%.", "The change was (5)%."), true);
});
