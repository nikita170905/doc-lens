// Stage 3c: table cells. Synthetic fixtures with made-up words only.
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../public/js/core/layout.js";

const it = (str, x, y, size = 10, page = 1) => ({ str, x, y, w: str.length * 5, h: size, fontSize: size, page });
const lineOf = (...items) => L.groupLines(items)[0];
const classify = (items) => L.classifyLines(L.groupLines(items));
const chunksOf = (items) => L.buildChunks({ docId: "d", docTitle: "Doc", lines: L.groupLines(items) });

// ---- merging lone symbols into the neighbouring number ----
test("C1 a lone currency symbol far from its number becomes one cell with it", () => {
  assert.deepEqual(lineOf(it("Alpha item", 50, 700), it("$", 200, 700), it("210.43", 300, 700)).cells, ["Alpha item", "$ 210.43"]);
});

test("C2 a lone percent sign or closing bracket attaches to the number before it", () => {
  assert.deepEqual(lineOf(it("Alpha item", 50, 700), it("6", 200, 700), it("%", 260, 700)).cells, ["Alpha item", "6%"]);
  assert.deepEqual(lineOf(it("Alpha item", 50, 700), it("(1,234", 200, 700), it(")", 300, 700)).cells, ["Alpha item", "(1,234)"]);
});

test("C3 other currency symbols merge too", () => {
  for (const symbol of ["€", "₹", "£"]) {
    assert.deepEqual(lineOf(it("Alpha item", 50, 700), it(symbol, 200, 700), it("55", 300, 700)).cells, ["Alpha item", `${symbol} 55`]);
  }
});

test("C4 a cell that merely ends with a symbol is not merged with the next cell", () => {
  assert.deepEqual(lineOf(it("Fee in $", 50, 700), it("12", 250, 700)).cells, ["Fee in $", "12"]);
});

test("C5 adjacent symbol and number keep the old behaviour (no extra space)", () => {
  assert.deepEqual(lineOf(it("Alpha item", 50, 700), it("$", 200, 700), it("55", 206, 700)).cells, ["Alpha item", "$55"]);
});

test("C6 a lone percent sign at the start of a line stays its own cell", () => {
  assert.deepEqual(lineOf(it("%", 50, 700), it("Alpha item", 200, 700)).cells, ["%", "Alpha item"]);
});

test("C7 a row split by symbols is one table row with one cell per value", () => {
  const items = [
    it("Net amount", 50, 700), it("$", 200, 700), it("100", 260, 700), it("$", 330, 700), it("90", 390, 700), it("$", 460, 700), it("80", 520, 700),
  ];
  const [line] = classify(items);
  assert.equal(line.kind, "table_row");
  assert.deepEqual(line.cells, ["Net amount", "$ 100", "$ 90", "$ 80"]);
});

// ---- headers ----
const row = (label, values, y) => [it(label, 50, y), ...values.map((v, i) => it(v, 200 + i * 100, y))];

test("C8 a header made of date-style period cells names the columns of the rows below it", () => {
  const items = [
    ...row("Years ended", ["Month 27, 2025", "Month 28, 2024"], 700),
    ...row("Alpha item", ["100", "90"], 686),
    ...row("Beta item", ["50", "45"], 672),
  ];
  const lines = classify(items);
  assert.equal(lines[0].kind, "table_header");
  const rows = chunksOf(items).filter((c) => c.type === "table_row");
  assert.deepEqual(rows[0].table.header, ["Years ended", "Month 27, 2025", "Month 28, 2024"]);
  assert.match(rows[0].indexText, /Month 27, 2025: 100; Month 28, 2024: 90/);
});

test("C9 repeated column labels stay in place so each value lines up with its own column", () => {
  const items = [
    it("2025", 200, 700), it("Change", 280, 700), it("2024", 360, 700), it("Change", 440, 700), it("2023", 520, 700),
    it("Alpha item", 50, 686), it("$", 200, 686), it("100", 230, 686), it("6", 300, 686), it("%", 330, 686), it("$", 360, 686), it("94", 390, 686), it("2", 460, 686), it("%", 485, 686), it("$", 520, 686), it("92", 550, 686),
    it("Beta item", 50, 672), it("$", 200, 672), it("50", 230, 672), it("4", 300, 672), it("%", 330, 672), it("$", 360, 672), it("48", 390, 672), it("1", 460, 672), it("%", 485, 672), it("$", 520, 672), it("47", 550, 672),
  ];
  const rows = chunksOf(items).filter((c) => c.type === "table_row");
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].table.cells, ["Alpha item", "$ 100", "6%", "$ 94", "2%", "$ 92"]);
  assert.match(rows[0].indexText, /2025: \$ 100; Change: 6%; 2024: \$ 94; Change: 2%; 2023: \$ 92/);
});

test("C10 a text line with two year-bearing cells and no table rows after it stays text", () => {
  const items = [...row("Founded in 2019", ["Moved in 2021"], 700), it("Some ordinary sentence follows here without numbers.", 50, 686)];
  assert.equal(classify(items)[0].kind, "text");
});

test("C11 a single-cell line holding a date is never a header", () => {
  const items = [it("For the year ended Month 27, 2025 and Month 28, 2024", 50, 700), ...row("Alpha item", ["100", "90"], 686), ...row("Beta item", ["50", "45"], 672)];
  assert.equal(classify(items)[0].kind, "text");
});

test("C12 a lone percent sign after a cell that is not a number stays its own cell", () => {
  assert.deepEqual(lineOf(it("Rate label", 50, 700), it("%", 250, 700)).cells, ["Rate label", "%"]);
});
