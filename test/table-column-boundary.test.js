import test from "node:test";
import assert from "node:assert/strict";
import * as tableModule from "../public/js/core/table.js";

const { checkTableClaim } = tableModule;

const tableP = {
  header: ["Feature", "Basic", "Plus", "Pro"],
  cells: ["Storage (GB)", "50", "200", "1000"],
};
const tableQ = {
  header: ["Metric", "Q1 2024", "Q2 2024"],
  cells: ["North", "120", "135"],
};
const tableU = {
  header: ["Item", "Zürich", "Genève"],
  cells: ["Sales", "10", "20"],
};

const cases = [
  [tableP, "The Plus plan provides 200 GB of storage.", "ok"],
  [tableP, "The Pro plan provides 1000 GB of storage.", "ok"],
  [tableP, "The Basic plan basically offers 50 GB.", "ok"],
  [tableP, "The professional Plus plan has 200 GB.", "ok"],
  [tableP, "A surplus of storage: Basic has 50 GB.", "ok"],
  [tableP, "The Pro plan provides 200 GB of storage.", "wrong_column"],
  [tableP, "The Plus plan has 1000 GB.", "wrong_column"],
  [tableQ, "North in Q2 2024 was 135.", "ok"],
  [tableQ, "North in Q1 2024 was 135.", "wrong_column"],
  [tableQ, "North was 135 in Q10.", "ok"],
  [tableU, "Sales in Genève were 20.", "ok"],
  [tableU, "Sales in Zürich were 20.", "wrong_column"],
];

for (const [table, claim, expected] of cases) {
  test(`checkTableClaim: ${claim}`, () => {
    assert.equal(checkTableClaim(claim, table).status, expected);
  });
}

test("heading mentions require whole Unicode letter/digit token boundaries", () => {
  const mentions = tableModule.findHeadingMentions;
  assert.equal(mentions("The Plus plan provides 200 GB.", "Pro").length, 0);
  assert.equal(mentions("basically offers 50 GB.", "Basic").length, 0);
  assert.equal(mentions("The professional plan.", "Pro").length, 0);
  assert.equal(mentions("A surplus of storage.", "Plus").length, 0);
  assert.equal(mentions("The Basic plan basically offers 50 GB.", "Basic").length, 1);
  assert.equal(mentions("The professional Plus plan has 200 GB.", "Pro").length, 0);
  assert.equal(mentions("The professional Plus plan has 200 GB.", "Plus").length, 1);
  assert.equal(mentions("A surplus of storage: Basic has 50 GB.", "Plus").length, 0);
  assert.equal(mentions("A surplus of storage: Basic has 50 GB.", "Basic").length, 1);
  assert.equal(mentions("North was 135 in Q10.", "Q1 2024").length, 0);
  assert.equal(mentions("Sales in Genève were 20.", "Genève").length, 1);
  assert.equal(mentions("Sales in Zürich were 20.", "Zürich").length, 1);
  assert.equal(mentions("North in Q2 2024, was 135.", "Q2 2024").length, 1);
  assert.equal(mentions("claim has ٢Pro in it.", "Pro").length, 0);
  assert.equal(mentions("North was 135 in Q10.", "Q1 2024").length, 0);
});
