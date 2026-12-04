import test from "node:test";
import assert from "node:assert/strict";
import { checkTableClaim, isPeriodLikeHeading } from "../public/js/core/table.js";
import { assessClaim } from "../public/js/core/verify.js";
import { buildContexts } from "../public/js/ask.js";
import { RETRIEVAL } from "../public/js/config.js";

const yearTable = {
  header: ["Measure", "2025", "2024"],
  cells: ["Output", "1200", "900"],
};
const quarterTable = {
  header: ["Measure", "Q1", "Q2"],
  cells: ["Noise", "20", "30"],
};
const planTable = {
  header: ["Measure", "Basic", "Plus"],
  cells: ["Load", "4", "7"],
};

test("period-like headings include years, quarters, and fiscal-year labels", () => {
  for (const heading of ["2025", "Q1", "q4", "FY24", "FY 2025", "Fiscal Year 24"]) {
    assert.equal(isPeriodLikeHeading(heading), true, heading);
  }
  for (const heading of ["Basic", "Plus Plan", "Quarterly", "FY plan"]) {
    assert.equal(isPeriodLikeHeading(heading), false, heading);
  }
});

test("table claims identify value columns generically", () => {
  const cases = [
    { table: yearTable, right: "Output was 900 in 2024.", wrong: "Output was 900 in 2025.", noHeading: "Output was 900." },
    { table: quarterTable, right: "Noise was 20 in Q1.", wrong: "Noise was 20 in Q2.", noHeading: "Noise was 20." },
    { table: planTable, right: "Load was 7 in Plus.", wrong: "Load was 7 in Basic.", noHeading: "Load was 7." },
  ];
  for (const { table, right, wrong, noHeading } of cases) {
    assert.equal(checkTableClaim(right, table).status, "ok", right);
    const mismatch = checkTableClaim(wrong, table);
    assert.equal(mismatch.status, "wrong_column", wrong);
    assert.ok(mismatch.detail.includes("7") || mismatch.detail.includes("20") || mismatch.detail.includes("900"));
    assert.equal(checkTableClaim(noHeading, table).status, table === planTable ? "ok" : "no_column", noHeading);
    assert.equal(checkTableClaim(`${table.cells[0]} was 999 in ${table.header[1]}.`, table).status, "ok");
  }
});

test("matching any source column is correct; empty and one-value headers skip checking", () => {
  assert.equal(checkTableClaim("Load was 4 in Basic.", {
    header: ["Measure", "Basic", "Plus"],
    cells: ["Load", "4", "4"],
  }).status, "ok");
  assert.equal(checkTableClaim("Load was 4 in Basic.", { header: [], cells: ["Load", "4", "8"] }).status, "ok");
  assert.equal(checkTableClaim("Load was 4 in Basic.", {
    header: ["Measure", "Basic"],
    cells: ["Load", "4"],
  }).status, "ok");
});

test("claim checker right-aligns headings when row and header lengths differ", () => {
  const table = {
    header: ["Measure", "Starter", "Advanced", "Premium"],
    cells: ["Requests", "12", "24"],
  };
  assert.equal(checkTableClaim("Requests was 12 in Advanced.", table).status, "ok");
  assert.equal(checkTableClaim("Requests was 12 in Premium.", table).status, "wrong_column");
});

test("assessClaim marks wrong and unspecified period columns", () => {
  const passage = "Output | 2025 | 2024\nOutput | 1200 | 900";
  const quote = "Output | 1200 | 900";
  const wrong = assessClaim(
    { text: "Output was 900 in 2025.", quote },
    [passage],
    [yearTable],
  );
  assert.equal(wrong.status, "unsupported");
  assert.match(wrong.reason, /900.*2024.*2025/);

  const missingColumn = assessClaim(
    { text: "Output was 900.", quote },
    [passage],
    [yearTable],
  );
  assert.equal(missingColumn.status, "partial");
  assert.equal(missingColumn.reason, "The claim doesn't say which column (2025, 2024) this number is under.");

  assert.equal(assessClaim(
    { text: "Output was 900 in 2024.", quote },
    [passage],
    [yearTable],
  ).status, "supported");
});

test("buildContexts prepends table headings and retains table metadata", () => {
  const rowChunk = {
    type: "table_row",
    text: "Output | 1200 | 900",
    page: 2,
    table: yearTable,
  };
  const textChunk = { type: "text", text: "Ordinary passage.", page: 3 };
  const contexts = buildContexts([{ chunk: rowChunk }, { chunk: textChunk }]);
  assert.equal(contexts[0].text, "Measure | 2025 | 2024\nOutput | 1200 | 900");
  assert.equal(contexts[0].chunk.table, yearTable);
  assert.equal(contexts[1].text, "Ordinary passage.");
  assert.equal(contexts[0].text.length <= RETRIEVAL.maxContextChars, true);
  assert.equal(contexts.reduce((sum, context) => sum + context.text.length, 0) <= RETRIEVAL.maxTotalContextChars, true);
});
