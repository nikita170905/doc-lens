import test from "node:test";
import assert from "node:assert/strict";
import { groupLines, classifyLines, buildChunks } from "../public/js/core/layout.js";
import { pdfTextItemsToLayoutItems } from "../public/js/core/pdftext.js";

const item = (str, x, y, page = 1, size = 10, w = str.length * 5) => ({ str, x, y, w, h: size, fontSize: size, page });

function fixture() {
  return [
    item("Results of Operations", 50, 700, 1, 16),
    item("Research and development expenses are costs of new products.", 50, 680),
    item("They increased during the year because of hiring.", 50, 668),
    item("(in millions)", 50, 640),
    item("2024", 300, 640),
    item("2023", 380, 640),
    item("R&D expense", 50, 620),
    item("4,540", 300, 620),
    item("3,969", 380, 620),
    item("Total revenue", 50, 604),
    item("97,690", 300, 604),
    item("96,773", 380, 604),
  ];
}

test("pdf.js text items map to layout items", () => {
  const mapped = pdfTextItemsToLayoutItems([
    { str: "Revenue", transform: [10, 0, 0, 12, 50, 700], width: 35, height: 11 },
  ], 3);
  assert.deepEqual(mapped, [{
    str: "Revenue",
    x: 50,
    y: 700,
    w: 35,
    h: 11,
    fontSize: 12,
    page: 3,
  }]);
});

test("groupLines splits cells on wide gaps and orders top to bottom", () => {
  const lines = groupLines(fixture());
  assert.equal(lines[0].text, "Results of Operations");
  const row = lines.find((l) => l.text.startsWith("R&D"));
  assert.deepEqual(row.cells, ["R&D expense", "4,540", "3,969"]);
  assert.equal(row.bbox.length, 4);
});

test("classifyLines finds headings, table headers and rows", () => {
  const kinds = classifyLines(groupLines(fixture())).map((l) => l.kind);
  assert.equal(kinds[0], "heading");
  assert.ok(kinds.includes("table_header"));
  assert.equal(kinds.filter((k) => k === "table_row").length, 2);
});

test("classifyLines detects generic table headers only before matching rows", () => {
  const synthetic = [
    item("Metric", 0, 700), item("Starter", 150, 700), item("Advanced", 300, 700),
    item("Requests", 0, 680), item("12", 150, 680), item("24", 300, 680),
    item("Storage", 0, 660), item("18", 150, 660), item("36", 300, 660),
    item("Category", 0, 620), item("Q1", 150, 620), item("Q2", 300, 620), item("Q3", 450, 620),
    item("Requests", 0, 600), item("10", 150, 600), item("20", 300, 600), item("30", 450, 600),
    item("Storage", 0, 580), item("15", 150, 580), item("25", 300, 580), item("35", 450, 580),
    item("Label", 0, 540), item("2025", 150, 540), item("2024", 300, 540),
    item("Requests", 0, 520), item("12", 150, 520), item("24", 300, 520),
    item("Storage", 0, 500), item("18", 150, 500), item("36", 300, 500),
    item("Metric", 0, 480), item("Starter", 150, 480), item("Advanced", 300, 480), item("Premium", 450, 480),
    item("Requests", 0, 460), item("12", 150, 460), item("24", 300, 460),
    item("Storage", 0, 440), item("18", 150, 440), item("36", 300, 440),
    item("Wide", 0, 400), item("gap", 150, 400), item("text", 300, 400),
    item("Ordinary prose continues.", 0, 380), item("Another sentence follows.", 0, 360),
    item("Only", 0, 340), item("Two", 150, 340),
  ];
  const lines = classifyLines(groupLines(synthetic));
  assert.equal(lines.find((line) => line.text === "Metric  Starter  Advanced").kind, "table_header");
  assert.equal(lines.find((line) => line.text === "Category  Q1  Q2  Q3").kind, "table_header");
  assert.equal(lines.find((line) => line.text === "Label  2025  2024").kind, "table_header");
  assert.equal(lines.find((line) => line.text === "Metric  Starter  Advanced  Premium").kind, "table_header");
  assert.equal(lines.find((line) => line.text === "Wide  gap  text").kind, "text");
  assert.equal(lines.find((line) => line.text === "Only  Two").kind, "text");
});

test("buildChunks makes one chunk per table row with headers and context attached", () => {
  const chunks = buildChunks({ docId: "d1", docTitle: "Acme 10-K 2024", lines: groupLines(fixture()) });
  const row = chunks.find((c) => c.type === "table_row" && c.text.startsWith("R&D"));
  assert.ok(row, "row chunk exists");
  assert.match(row.indexText, /Acme 10-K 2024 > Results of Operations/);
  assert.match(row.indexText, /2024: 4,540/);
  assert.match(row.indexText, /2023: 3,969/);
  assert.equal(row.lines.length, 1);
  assert.equal(row.lines[0].fontSize, 10);
  const text = chunks.find((c) => c.type === "text");
  assert.match(text.text, /hiring\.$/);
  assert.equal(text.section, "Results of Operations");
});

test("buildChunks carries header and cells on table rows", () => {
  const lines = groupLines([
    item("Metric", 0, 700), item("Starter", 150, 700), item("Advanced", 300, 700),
    item("Requests", 0, 680), item("12", 150, 680), item("24", 300, 680),
    item("Storage", 0, 660), item("18", 150, 660), item("36", 300, 660),
  ]);
  const rows = buildChunks({ docId: "synthetic", docTitle: "Synthetic", lines })
    .filter((chunk) => chunk.type === "table_row");
  assert.deepEqual(rows[0].table, { header: ["Metric", "Starter", "Advanced"], cells: ["Requests", "12", "24"] });
  assert.deepEqual(rows[1].table, { header: ["Metric", "Starter", "Advanced"], cells: ["Storage", "18", "36"] });
});

test("buildChunks matches short rows to headers by position and uses an empty header when absent", () => {
  const aligned = buildChunks({
    docId: "synthetic",
    docTitle: "Synthetic",
    lines: groupLines([
      item("Metric", 0, 700), item("Starter", 150, 700), item("Advanced", 300, 700), item("Premium", 450, 700),
      item("Requests", 0, 680), item("12", 150, 680), item("24", 300, 680),
      item("Storage", 0, 660), item("18", 150, 660), item("36", 300, 660),
    ]),
  }).filter((chunk) => chunk.type === "table_row");
  assert.deepEqual(aligned[0].table, {
    header: ["Metric", "Starter", "Advanced"], // 12 and 24 are printed under Starter and Advanced
    cells: ["Requests", "12", "24"],
  });

  const unheaded = buildChunks({
    docId: "synthetic",
    docTitle: "Synthetic",
    lines: groupLines([item("Requests", 0, 700), item("12", 150, 700), item("24", 300, 700)]),
  }).find((chunk) => chunk.type === "table_row");
  assert.deepEqual(unheaded.table, { header: [], cells: ["Requests", "12", "24"] });
});

test("long paragraphs split only at line ends that finish a sentence", () => {
  const items = [];
  for (let i = 0; i < 40; i++) items.push(item(`Sentence number ${i} is here and ends properly.`, 50, 700 - i * 12));
  const chunks = buildChunks({ docId: "d", docTitle: "T", lines: groupLines(items), maxChars: 300 });
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.match(c.text, /properly\.$/);
});

const rowsOf = (items) => buildChunks({ docId: "d", docTitle: "T", lines: groupLines(items) }).filter((c) => c.type === "table_row");
const grid = (y, ...cells) => cells.flatMap((s, i) => (s === null ? [] : [item(s, i * 150, y)]));
const header = (y) => grid(y, "Metric", "Starter", "Advanced", "Premium", "Elite");

for (const [where, cells, expected] of [
  ["first", ["Seats", null, "7", "9", "11"], /Advanced: 7; Premium: 9; Elite: 11/],
  ["middle", ["Seats", "5", null, "9", "11"], /Starter: 5; Premium: 9; Elite: 11/],
  ["last", ["Seats", "5", "7", "9", null], /Starter: 5; Advanced: 7; Premium: 9/],
]) {
  test(`a row missing its ${where} value keeps each value under its own header`, () => {
    const rows = rowsOf([...header(700), ...grid(680, "Requests", "12", "24", "36", "48"), ...grid(660, ...cells)]);
    assert.match(rows.find((r) => r.text.startsWith("Seats")).indexText, expected);
  });
}

test("dashes and bracketed currency count as table values", () => {
  const rows = rowsOf([
    ...grid(700, "Item", "2025", "2024", "2023"),
    ...grid(680, "Other", "\u2014", "\u2014", "41"),
    ...grid(660, "Loss", "$(12)", "$(15)", "$(19)"),
  ]);
  assert.deepEqual(rows.map((r) => r.table.cells[0]), ["Other", "Loss"]);
});

test("a short label inside a table keeps the header", () => {
  const rows = rowsOf([
    ...header(700),
    ...grid(680, "Requests", "12", "24", "36", "48"),
    ...grid(660, "Storage", "1", "2", "3", "4"),
    item("Usage limits:", 0, 640),
    ...grid(620, "Seats", "5", "6", "7", "8"),
  ]);
  assert.equal(rows.at(-1).table.header[1], "Starter");
});

test("a number joined to its title is still a numbered heading", () => {
  const lines = classifyLines(groupLines([item("6.14Sterility Treatment", 50, 700), item("This is ordinary body text that follows the heading above it.", 50, 680)]));
  assert.equal(lines[0].kind, "heading");
});

test("an unlabelled header and a blank value do not shift columns when the counts happen to match", () => {
  const rows = rowsOf([
    ...grid(700, null, "2025", "2024", "2023"),
    ...grid(680, "Requests", "12", "24", "36"),
    ...grid(660, "Seats", "5", null, "9"),
  ]);
  assert.match(rows[1].indexText, /2025: 5; 2023: 9/);
});

test("an explicit space item between tightly justified items preserves the word space", () => {
  const lines = groupLines([
    { str: "emergency repair", x: 100, y: 700, w: 90, h: 11, fontSize: 11, page: 1 },
    { str: " ", x: 190, y: 700, w: 1.6, h: 11, fontSize: 11, page: 1 },
    { str: "work by", x: 191.6, y: 700, w: 40, h: 11, fontSize: 11, page: 1 },
  ]);
  assert.equal(lines[0].text, "emergency repair work by");
});

test("subscripts and superscripts on the same formula stay on one line in x order", () => {
  const lines = groupLines([
    { str: "sim(q, p) = E", x: 120, y: 675.4, w: 63, h: 10.9, fontSize: 10.9, page: 1 },
    { str: "Q", x: 183.7, y: 673.7, w: 6, h: 8.0, fontSize: 8.0, page: 1 },
    { str: "(q)", x: 190.9, y: 675.4, w: 12, h: 10.9, fontSize: 10.9, page: 1 },
    { str: "\u1D40", x: 203.5, y: 679.9, w: 5, h: 8.0, fontSize: 8.0, page: 1 },
    { str: "E", x: 209.6, y: 675.4, w: 7, h: 10.9, fontSize: 10.9, page: 1 },
    { str: "P", x: 217.6, y: 673.7, w: 5, h: 8.0, fontSize: 8.0, page: 1 },
    { str: "(p).", x: 224.6, y: 675.4, w: 16, h: 10.9, fontSize: 10.9, page: 1 },
  ]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, "sim(q, p) = EQ(q)\u1D40EP (p).");
});