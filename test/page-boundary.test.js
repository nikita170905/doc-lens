// Stage 3a: page-exact chunks and removal of repeated running headers/footers.
// All fixtures are SYNTHETIC (made-up words). Namespace import so each test fails on its own
// before the feature exists, instead of the whole file failing to load.
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../public/js/core/layout.js";

const item = (str, x, y, page, size = 10) => ({ str, x, y, w: str.length * 5, h: size, fontSize: size, page });
const ADJ = ["amber", "basalt", "cobalt", "dusky", "ember", "fallow", "glacial", "hollow", "ivory", "jasper"];
const NOUN = ["river", "ridge", "harbor", "meadow", "quarry", "summit", "valley", "canyon", "forest", "island"];
const MOOD = ["calm", "brisk", "dim", "tidy", "stark", "mild", "vast", "crisp", "lean", "warm"];
// Unique, digit-free sentence for every k in 0..999 (so body lines never look like repeated lines).
const unique = (k) => `The ${ADJ[k % 10]} ${NOUN[Math.floor(k / 10) % 10]} stayed ${MOOD[Math.floor(k / 100) % 10]} all day.`;
const HEADER = "Quarterly Gadget Review";

function textPage(page, { header, footer, bodyCount = 8 } = {}) {
  const items = [];
  if (header) items.push(item(header, 50, 780, page));
  for (let i = 0; i < bodyCount; i++) items.push(item(unique(page * 20 + i), 50, 740 - i * 14, page));
  if (footer) items.push(item(footer, 50, 40, page));
  return items;
}
const run = (items, opts = {}) => L.buildChunks({ docId: "d", docTitle: "Doc", lines: L.groupLines(items), ...opts });
const row = (page, y, label, a, b, c) => [item(label, 50, y, page), item(a, 250, y, page), item(b, 350, y, page), item(c, 450, y, page)];
const countIn = (haystack, needle) => haystack.split(needle).length - 1;

test("running headers and footers are removed and every chunk sits on exactly one page", () => {
  const items = [1, 2, 3].flatMap((p) => textPage(p, { header: HEADER, footer: `Review page ${p} of 3` }));
  const chunks = run(items, { maxChars: 120 });
  assert.ok(chunks.length >= 3);
  for (const c of chunks) {
    assert.ok(!c.text.includes(HEADER), `header leaked into chunk: ${c.text}`);
    assert.ok(!/Review page \d/.test(c.text), `footer leaked into chunk: ${c.text}`);
    assert.ok(!c.section.includes("Gadget"), "removed lines must not affect section tracking");
    const pages = new Set(c.lines.map((l) => l.page));
    assert.equal(pages.size, 1, `chunk spans pages ${[...pages]}: ${c.text}`);
    assert.equal(c.page, [...pages][0]);
  }
  const all = chunks.map((c) => c.text).join(" ");
  for (const p of [1, 2, 3]) assert.ok(all.includes(unique(p * 20)), "body text must be kept");
});

test("a paragraph that continues onto the next page becomes one chunk per page", () => {
  const items = [
    ...textPage(1, { bodyCount: 3 }),
    item("The warranty also covers parts that", 50, 698, 1),
    item("and labour for twelve months.", 50, 740, 2),
    item(unique(300), 50, 726, 2),
  ];
  const chunks = run(items);
  const a = chunks.find((c) => c.text.includes("warranty also covers"));
  const b = chunks.find((c) => c.text.includes("and labour for twelve months"));
  assert.ok(a && b);
  assert.notEqual(a.id, b.id);
  assert.equal(a.page, 1);
  assert.equal(b.page, 2);
});

test("a table keeps its header across a page break, and a heading still resets it", () => {
  const p1 = [
    item(HEADER, 50, 780, 1),
    ...row(1, 700, "Item", "Basic", "Plus", "Pro"),
    ...row(1, 686, "Storage", "50", "200", "1000"),
    ...row(1, 672, "Support", "8", "12", "24"),
    item("Review page 1 of 3", 50, 40, 1),
  ];
  const p2 = [
    item(HEADER, 50, 780, 2),
    ...row(2, 740, "Seats", "1", "5", "20"),
    ...row(2, 726, "Domains", "1", "3", "10"),
    item("Review page 2 of 3", 50, 40, 2),
  ];
  const p3 = [
    item(HEADER, 50, 780, 3),
    item("Pricing notes", 50, 740, 3, 16),
    ...row(3, 720, "Seats", "2", "6", "21"),
    item(unique(400), 50, 700, 3),
    item("Review page 3 of 3", 50, 40, 3),
  ];
  const chunks = run([...p1, ...p2, ...p3]);
  const rows = chunks.filter((c) => c.type === "table_row");
  assert.equal(rows.length, 5);
  for (const c of chunks.filter((x) => x.type === "text")) {
    assert.ok(!c.text.includes("Gadget Review") && !c.text.includes("Review page"), `leaked: ${c.text}`);
  }
  const seats2 = rows.find((r) => r.page === 2 && r.table.cells[0] === "Seats");
  assert.deepEqual(seats2.table.header, ["Item", "Basic", "Plus", "Pro"]);
  assert.match(seats2.indexText, /Plus: 5/);
  const domains2 = rows.find((r) => r.page === 2 && r.table.cells[0] === "Domains");
  assert.deepEqual(domains2.table.header, ["Item", "Basic", "Plus", "Pro"]);
  const afterHeading = rows.find((r) => r.page === 3);
  assert.deepEqual(afterHeading.table.header, [], "a heading resets the table header");
});

test("lines that must be KEPT are kept: too few pages, mid-page repeats, and table rows", () => {
  const pageItems = (p) => {
    const out = [];
    for (let i = 0; i < 10; i++) {
      const y = 760 - i * 14;
      if (i === 8) out.push(...[item("Total", 50, y, p), item("10", 250, y, p), item("20", 350, y, p)]);
      else if (i === 0 && p <= 2) out.push(item("Draft notice internal use only", 50, y, p));
      else if (i === 5 && p <= 4) out.push(item("Restated amounts apply to this period", 50, y, p));
      else out.push(item(unique(p * 20 + i), 50, y, p));
    }
    return out;
  };
  const chunks = run([1, 2, 3, 4, 5].flatMap(pageItems));
  const text = chunks.filter((c) => c.type === "text").map((c) => c.text).join(" ");
  assert.equal(countIn(text, "Draft notice internal use only"), 2, "a line on only 2 pages is kept");
  assert.equal(countIn(text, "Restated amounts apply to this period"), 4, "a mid-page repeat is kept");
  assert.equal(chunks.filter((c) => c.type === "table_row" && c.table.cells[0] === "Total").length, 5, "table rows are never removed");
});

test("digit-only lines at a consistent position on 3+ pages are removed", () => {
  const items = [7, 8, 9, 10].flatMap((n, i) => textPage(i + 1, { footer: String(n), bodyCount: 5 }));
  const chunks = run(items);
  assert.ok(chunks.length >= 4);
  for (const c of chunks) assert.ok(!/\d/.test(c.text), `page number leaked: ${c.text}`);
});

test("with fewer than 3 pages nothing is removed", () => {
  const items = [1, 2].flatMap((p) => textPage(p, { header: HEADER, footer: `Review page ${p} of 2`, bodyCount: 3 }));
  const text = run(items).map((c) => c.text).join(" ");
  assert.equal(countIn(text, HEADER), 2);
  assert.equal(countIn(text, "Review page"), 2);
});

test("the detector reports normalized patterns and how many pages each appeared on", () => {
  assert.equal(L.normalizeRunningText("  Page 12   of 40 "), "page # of #");
  const items = [1, 2, 3].flatMap((p) => textPage(p, { header: HEADER, footer: `Review page ${p} of 3` }));
  const lines = L.classifyLines(L.groupLines(items));
  const res = L.findRunningLines(lines);
  assert.equal(res.remove.size, 6);
  const byPattern = Object.fromEntries(res.patterns.map((p) => [p.pattern, p.pages]));
  assert.equal(byPattern["quarterly gadget review"], 3);
  assert.equal(byPattern["review page # of #"], 3);
  const stripped = L.stripRunningLines(L.groupLines(items));
  assert.equal(stripped.removed, 6);
  assert.equal(stripped.lines.length, L.groupLines(items).length - 6);
});

test("a footer that floats to a different height on each page is still removed (printed web pages)", () => {
  // Each page's footer is the LAST line, but its height depends on how much text the page holds.
  const page = (p, bodyCount) => [
    ...textPage(p, { bodyCount }),
    item(`Gadget Review | ${p}`, 50, 740 - bodyCount * 14 - 30 - p * 7, p),
  ];
  const items = [1, 2, 3, 4].flatMap((p) => page(p, 4 + p));
  const text = run(items).map((c) => c.text).join(" ");
  assert.ok(!text.includes("Gadget Review"), `floating footer leaked: ${text}`);
  for (const p of [1, 2, 3, 4]) assert.ok(text.includes(unique(p * 20)), "body text must be kept");
});

test("a repeated line is not removed when it sits on different page edges", () => {
  // Top line on pages 1 and 2, bottom line on page 3: neither edge reaches 3 pages.
  const items = [
    ...textPage(1, { header: HEADER, bodyCount: 3 }),
    ...textPage(2, { header: HEADER, bodyCount: 3 }),
    ...textPage(3, { footer: HEADER, bodyCount: 3 }),
  ];
  const text = run(items).map((c) => c.text).join(" ");
  assert.equal(countIn(text, HEADER), 3);
});

test("a repeated line at a very different rank from the edge is kept", () => {
  // 12 pages. The line is the FIRST line on pages 1-10 (a running header) but only the THIRD line
  // on pages 11-12, so those two do not match the others' position and stay.
  const items = [];
  for (let p = 1; p <= 12; p++) {
    if (p <= 10) items.push(item(HEADER, 50, 780, p), ...textPage(p, { bodyCount: 5 }));
    else items.push(...textPage(p, { bodyCount: 5 }), item(HEADER, 50, 740 - 2 * 14 + 7, p));
  }
  const text = run(items).map((c) => c.text).join(" ");
  assert.equal(countIn(text, HEADER), 2);
});

test("lines classified as headings are never removed, even when they repeat", () => {
  const items = [1, 2, 3].flatMap((p) => [item("Gadget Handbook", 50, 780, p, 16), ...textPage(p, { bodyCount: 4 })]);
  const chunks = run(items);
  assert.ok(chunks.length >= 3);
  for (const c of chunks) assert.ok(c.section.includes("Gadget Handbook"));
});
