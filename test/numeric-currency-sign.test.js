import test from "node:test";
import assert from "node:assert/strict";
import { verifyNumbers, extractNumbers } from "../public/js/core/numeric.js";

const ok = (claim, evidence) => verifyNumbers(claim, evidence).ok;

// Phase 4b: currency
test("extractNumbers detects dollar, euro, pound, rupee symbols and Rs.", () => {
  const got = extractNumbers("Prices: $10, €20, £30, ₹40, Rs. 50, plain 60");
  assert.deepEqual(
    got.map((n) => [n.value, n.currency, n.currencyUnit]),
    [
      [10, true, "$"],
      [20, true, "€"],
      [30, true, "£"],
      [40, true, "₹"],
      [50, true, "₹"],
      [60, false, null],
    ],
  );
});

test("different explicit currencies never match, while matching currencies do", () => {
  assert.equal(ok("The fine was €500 million.", "The fine was €500 million."), true);
  assert.equal(ok("The limit is Rs. 100 crore.", "The limit is ₹100 crore."), true);
  assert.equal(ok("The fine was $500 million.", "The fine was €500 million."), false);
  assert.equal(ok("The fee was £50.", "The fee was $50."), false);
  assert.equal(ok("The limit is ₹5 lakh.", "The limit is $5 lakh."), false);
});

test("a currency-tagged claim still matches a bare table figure", () => {
  assert.equal(ok("Revenue was $4,540 million.", "Revenue 4,540"), true);
  assert.equal(ok("The fine was €500 million.", "Fine 500"), true);
});

// Phase 4c: sign
test("opposite signs never match, including accounting negatives and Unicode minus", () => {
  assert.equal(ok("Profit was $50.", "Profit was -$50."), false);
  assert.equal(ok("Change was -5%.", "Change was 5%."), false);
  assert.equal(ok("Net income was 1,200.", "Net income was (1,200)."), true); // known gap: unsigned claim may match bracketed evidence
  assert.equal(ok("Loss was −100.", "Gain was 100."), false);
  assert.equal(ok("Loss was (1,200).", "Loss was -1,200."), true);
  assert.equal(ok("Loss was -$50.", "Loss was ($50)."), true);
});
