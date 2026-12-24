// Two-column reading order. Synthetic fixtures, made-up words.
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../public/js/core/layout.js";

const it = (str, x, y, page = 1, size = 10) => ({ str, x, y, w: str.length * 5, h: size, fontSize: size, page });
const ADJ = ["amber", "basalt", "cobalt", "dusky", "ember", "fallow", "glacial", "hollow", "ivory", "jasper"];
const sentence = (tag, i) => `${tag}${i} ${ADJ[i % 10]} ${ADJ[(i + 3) % 10]} ${ADJ[(i + 6) % 10]} settled calmly.`.padEnd(44, "x").slice(0, 44);
// n lines per column. left x=50 (45 chars -> 225pt), right x=320. rightShift moves right baselines.
function twoColumns(n, { page = 1, rightShift = 0, top = 760 } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(it(sentence("L", i), 50, top - i * 13, page));
    out.push(it(sentence("R", i), 320, top - i * 13 - rightShift, page));
  }
  return out;
}
const texts = (items) => L.groupLines(items).map((l) => l.text);

test("K1 a two-column page is read left column first, then right column, one cell per line", () => {
  const lines = L.groupLines(twoColumns(12));
  assert.ok(lines.every((l) => l.cells.length === 1));
  const order = lines.map((l) => l.text[0] + l.text.match(/\d+/)[0]);
  assert.deepEqual(order, [...Array.from({ length: 12 }, (_, i) => `L${i}`), ...Array.from({ length: 12 }, (_, i) => `R${i}`)]);
});

test("K2 a full-width title and footer stay first and last, columns in between", () => {
  const items = [it("Wide Title Across Both Columns Here Today", 150, 790), ...twoColumns(10), it("Footer Line Across Both Columns Here", 160, 40)];
  const t = texts(items);
  assert.equal(t[0].startsWith("Wide Title"), true);
  assert.equal(t[t.length - 1].startsWith("Footer Line"), true);
  assert.equal(t[1].startsWith("L0"), true);
  assert.equal(t[11].startsWith("R0"), true);
});

test("K3 a single-column page keeps its order and cells", () => {
  const items = Array.from({ length: 14 }, (_, i) => it(`${sentence("S", i)} ${sentence("T", i)}`.slice(0, 88), 50, 760 - i * 13));
  const lines = L.groupLines(items);
  assert.deepEqual(lines.map((l) => l.text.slice(0, 2)), Array.from({ length: 14 }, (_, i) => `S${i}`.slice(0, 2)));
  assert.ok(lines.every((l) => l.cells.length === 1));
});

test("K4 a numeric table is not read as columns", () => {
  const items = [];
  for (let i = 0; i < 12; i++) items.push(it(`Item label ${i} long text`, 50, 760 - i * 13), it(String(1000 + i * 7), 320, 760 - i * 13), it(String(2000 + i * 9), 420, 760 - i * 13));
  assert.ok(L.groupLines(items).every((l) => l.cells.length === 3));
});

test("K5 a short label column beside a text column is not read as columns", () => {
  const items = [];
  for (let i = 0; i < 12; i++) items.push(it(`Label ${i}`, 50, 760 - i * 13), it(sentence("R", i), 320, 760 - i * 13));
  assert.ok(L.groupLines(items).every((l) => l.cells.length === 2));
});

test("K6 columns whose baselines do not line up are still read column by column", () => {
  const order = texts(twoColumns(12, { rightShift: 4 })).map((s) => s[0]);
  assert.deepEqual(order, [...Array(12).fill("L"), ...Array(12).fill("R")]);
  const order2 = texts(twoColumns(12, { rightShift: 7 })).map((s) => s[0]);
  assert.deepEqual(order2, [...Array(12).fill("L"), ...Array(12).fill("R")]);
});

test("K7 a page with only a few rows is left alone", () => {
  assert.ok(L.groupLines(twoColumns(4)).every((l) => l.cells.length === 2));
});

test("K8 each page decides on its own", () => {
  const page2 = Array.from({ length: 14 }, (_, i) => it(`${sentence("S", i)} ${sentence("T", i)}`.slice(0, 88), 50, 760 - i * 13, 2));
  const lines = L.groupLines([...twoColumns(12), ...page2]);
  assert.ok(lines.filter((l) => l.page === 1).every((l) => l.cells.length === 1));
  assert.deepEqual(lines.filter((l) => l.page === 2).map((l) => l.text.slice(0, 2)), Array.from({ length: 14 }, (_, i) => `S${i}`.slice(0, 2)));
});

test("K9 chunks follow the column: consecutive left-column lines stay together", () => {
  const chunks = L.buildChunks({ docId: "d", docTitle: "Doc", lines: L.groupLines(twoColumns(12)), maxChars: 5000 });
  const text = chunks.map((c) => c.text).join(" ");
  assert.ok(text.includes(`${sentence("L", 3)} ${sentence("L", 4)}`), "left lines must be adjacent");
  assert.ok(!text.includes(`${sentence("L", 3)} ${sentence("R", 3)}`), "left and right lines must not interleave");
});

test("K10 a column that is longer than the other still ends the page in order", () => {
  const items = [...twoColumns(12), ...Array.from({ length: 4 }, (_, i) => it(sentence("M", i), 50, 760 - (12 + i) * 13))];
  const t = texts(items).map((s) => s[0]);
  assert.deepEqual(t, [...Array(12).fill("L"), ...Array(4).fill("M"), ...Array(12).fill("R")]);
});

test("columnGutter reports the gutter x for a two-column page and null otherwise", () => {
  const g = L.columnGutter(twoColumns(12));
  assert.ok(g > 275 && g < 320, `gutter ${g}`);
  assert.equal(L.columnGutter(Array.from({ length: 14 }, (_, i) => it(`${sentence("S", i)} ${sentence("T", i)}`.slice(0, 88), 50, 760 - i * 13))), null);
});

const cellCounts = (items) => L.groupLines(items).map((l) => l.cells.length);

test("K11 too many full-width rows: no column reading", () => {
  const items = [...twoColumns(6), ...Array.from({ length: 6 }, (_, i) => it(`${sentence("W", i)} ${sentence("V", i)}`.slice(0, 88), 50, 600 - i * 13))];
  assert.equal(cellCounts(items).filter((n) => n === 2).length, 6);
});

test("K12 a side with only a small share of the text: no column reading", () => {
  const items = [];
  for (let i = 0; i < 30; i++) items.push(it(sentence("L", i), 50, 760 - i * 13));
  for (let i = 0; i < 5; i++) items.push(it(sentence("R", i).slice(0, 35), 320, 760 - i * 13));
  assert.equal(cellCounts(items).filter((n) => n === 2).length, 5);
});

test("K13 two sides of long digit strings are numbers, not columns", () => {
  const digits = (i) => `${1000000 + i * 7919}${2000000 + i * 104729}${3000000 + i * 1299709}`.padEnd(44, "7").slice(0, 44);
  const items = [];
  for (let i = 0; i < 12; i++) items.push(it(digits(i), 50, 760 - i * 13), it(digits(i + 50), 320, 760 - i * 13));
  assert.ok(cellCounts(items).every((n) => n === 2));
});

test("K14 two narrow text columns are not read as columns", () => {
  const items = [];
  for (let i = 0; i < 12; i++) items.push(it(`Alpha ${i} beta`.padEnd(12, "x"), 50, 760 - i * 13), it(`Gamma ${i} delta`.padEnd(12, "x"), 320, 760 - i * 13));
  assert.ok(cellCounts(items).every((n) => n === 2));
});

test("K15 a side with fewer than four rows: no column reading", () => {
  const items = [];
  for (let i = 0; i < 8; i++) items.push(it(sentence("L", i), 50, 760 - i * 13));
  for (let i = 0; i < 3; i++) items.push(it(`${sentence("R", i)} ${sentence("Q", i)}`.slice(0, 60), 320, 760 - i * 13));
  assert.equal(cellCounts(items).filter((n) => n === 2).length, 3);
});

test("K16 a narrow river that is shifted from row to row is not a gutter", () => {
  const items = [];
  for (let i = 0; i < 12; i++) {
    const end = 200 + (i % 2) * 10; // left text ends at 200 or 210; every gap is 15.5pt, but they only overlap by 5.5pt
    items.push(it("x".repeat((end - 50) / 5), 50, 760 - i * 13), it(sentence("R", i), end + 15.5, 760 - i * 13));
  }
  assert.ok(cellCounts(items).every((n) => n === 2));
});

test("K17 a 14pt academic-paper gutter at 10.9pt font size is still detected as two columns", () => {
  const items = [];
  for (let i = 0; i < 12; i++) {
    items.push(
      { str: sentence("L", i), x: 72, y: 720 - i * 13, w: 220, h: 10.9, fontSize: 10.9, page: 1 },
      { str: sentence("R", i), x: 306, y: 720 - i * 13, w: 220, h: 10.9, fontSize: 10.9, page: 1 },
    );
  }
  const lines = L.groupLines(items);
  assert.ok(lines.every((l) => l.cells.length === 1));
  assert.equal(lines[0].text.startsWith("L0"), true);
  assert.equal(lines[12].text.startsWith("R0"), true);
});
