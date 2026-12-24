import test from "node:test";
import assert from "node:assert/strict";
import { groupLines, buildChunks } from "../public/js/core/layout.js";

const item = (str, x, y, page = 1, w = str.length * 5, extra = {}) => ({
  str,
  x,
  y,
  w,
  h: 10,
  fontSize: 10,
  page,
  ...extra,
});

const chunks = (items) => buildChunks({
  docId: "sample",
  docTitle: "Sample",
  lines: groupLines(items),
});

test("multi-line spanning headers merge onto each overlapped column", () => {
  const rows = chunks([
    item("2025", 130, 700, 1, 20),
    item("2024", 270, 700, 1, 20),
    item("Metric", 0, 686, 1, 30),
    item("Amount", 100, 686, 1, 30),
    item("Rate", 160, 686, 1, 20),
    item("Amount", 240, 686, 1, 30),
    item("Rate", 300, 686, 1, 20),
    item("Alpha", 0, 670, 1, 25),
    item("100", 100, 670, 1, 20),
    item("4.5%", 160, 670, 1, 20),
    item("90", 240, 670, 1, 20),
    item("4.0%", 300, 670, 1, 20),
    item("Beta", 0, 656, 1, 20),
    item("200", 100, 656, 1, 20),
    item("5.0%", 160, 656, 1, 20),
    item("180", 240, 656, 1, 20),
    item("4.5%", 300, 656, 1, 20),
  ]).filter((c) => c.type === "table_row");

  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].table.header, [
    "Metric",
    "2025 Amount",
    "2025 Rate",
    "2024 Amount",
    "2024 Rate",
  ]);
});

test("header fragments align by horizontal position when a middle column has no second line", () => {
  const rows = chunks([
    item("Record", 0, 700, 1, 30),
    item("North", 100, 700, 1, 25),
    item("Center", 200, 700, 1, 30),
    item("South", 300, 700, 1, 25),
    item("Kind", 2, 686, 1, 20),
    item("Upper", 102, 686, 1, 25),
    item("Lower", 302, 686, 1, 25),
    item("Koru", 0, 670, 1, 20),
    item("10", 100, 670, 1, 15),
    item("20", 200, 670, 1, 15),
    item("30", 300, 670, 1, 15),
    item("Vela", 0, 656, 1, 20),
    item("40", 100, 656, 1, 15),
    item("50", 200, 656, 1, 15),
    item("60", 300, 656, 1, 15),
  ]).filter((c) => c.type === "table_row");

  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].table.header, ["Record Kind", "North Upper", "Center", "South Lower"]);
});

test("single-cell table dividers and sub-labels preserve the active header", () => {
  const rows = chunks([
    item("Body line one with enough characters to establish the body font.", 0, 760, 1, 300, { font: "F1" }),
    item("2025", 120, 700, 1, 20, { font: "F1" }),
    item("2024", 200, 700, 1, 20, { font: "F1" }),
    item("SECTION A:", 80, 684, 1, 60, { font: "F2" }),
    item("Sub-group:", 0, 670, 1, 50, { font: "F1" }),
    item("Item one", 0, 656, 1, 40, { font: "F1" }),
    item("100", 120, 656, 1, 20, { font: "F1" }),
    item("90", 200, 656, 1, 20, { font: "F1" }),
    item("Item two", 0, 642, 1, 40, { font: "F1" }),
    item("200", 120, 642, 1, 20, { font: "F1" }),
    item("180", 200, 642, 1, 20, { font: "F1" }),
    item("SECTION B:", 80, 626, 1, 60, { font: "F2" }),
    item("Item three", 0, 610, 1, 45, { font: "F1" }),
    item("300", 120, 610, 1, 20, { font: "F1" }),
    item("270", 200, 610, 1, 20, { font: "F1" }),
  ]).filter((c) => c.type === "table_row");

  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].table.header, ["", "2025", "2024"]);
  assert.deepEqual(rows[2].table.header, ["", "2025", "2024"]);
});

test("ordinary prose between tables resets the active header", () => {
  const rows = chunks([
    item("Metric", 0, 700, 1, 30),
    item("2025", 120, 700, 1, 20),
    item("2024", 200, 700, 1, 20),
    item("Koru", 0, 684, 1, 20),
    item("10", 120, 684, 1, 15),
    item("20", 200, 684, 1, 15),
    item("Vela", 0, 670, 1, 20),
    item("30", 120, 670, 1, 15),
    item("40", 200, 670, 1, 15),
    item("This is an ordinary prose sentence explaining the figures above in detail.", 0, 630, 1, 350),
    item("Yara", 0, 600, 1, 20),
    item("50", 120, 600, 1, 15),
    item("60", 200, 600, 1, 15),
  ]).filter((c) => c.type === "table_row");

  assert.equal(rows.length, 3);
  assert.deepEqual(rows[2].table.header, []);
});

test("a currency symbol before the next column joins the next number, not the previous cell", () => {
  const rows = chunks([
    item("Activity", 0, 700, 1, 40),
    item("Units", 100, 700, 1, 25),
    item("Price", 180, 700, 1, 25),
    item("Vested", 0, 684, 1, 30),
    item("(500)", 100, 684, 1, 25),
    item("$", 132, 684, 1, 5),
    item("159.85", 180, 684, 1, 30),
    item("Granted", 0, 670, 1, 35),
    item("200", 100, 670, 1, 20),
    item("$", 132, 670, 1, 5),
    item("226.68", 180, 670, 1, 30),
  ]).filter((c) => c.type === "table_row");

  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].table.cells, ["Vested", "(500)", "$ 159.85"]);
});
