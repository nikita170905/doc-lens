// Stage 3b: headings from font identity and generic numbering.
// All fixtures are SYNTHETIC (made-up words). Namespace imports so each test fails on its own
// before the feature exists, instead of the whole file failing to load.
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../public/js/core/layout.js";
import * as P from "../public/js/core/pdftext.js";

const BODY = "fB";
const ALT = "fH";
const item = (str, x, y, page = 1, size = 10, font) => ({
  str, x, y, w: str.length * 5, h: size, fontSize: size, page, ...(font ? { font } : {}),
});
const ADJ = ["amber", "basalt", "cobalt", "dusky", "ember", "fallow", "glacial", "hollow", "ivory", "jasper"];
const NOUN = ["river", "ridge", "harbor", "meadow", "quarry", "summit", "valley", "canyon", "forest", "island"];
const unique = (k) => `The ${ADJ[k % 10]} ${NOUN[Math.floor(k / 10) % 10]} stayed calm all day long.`;
const bodyLine = (k, y, page = 1, font = BODY) => item(unique(k), 50, y, page, 10, font);
// One page: body lines with the given extra lines spliced in at the given line positions.
function page(pageNo, plan, font = BODY) {
  const out = [];
  let y = 760;
  plan.forEach((entry, i) => {
    if (typeof entry === "string") out.push(item(entry, 50, y, pageNo, 10, ALT));
    else if (entry && entry.str) out.push(item(entry.str, 50, y, pageNo, entry.size || 10, entry.font === undefined ? ALT : entry.font));
    else out.push(bodyLine(pageNo * 40 + i, y, pageNo, font));
    y -= 14;
  });
  return out;
}
const body = (n) => Array.from({ length: n }, () => null);
const classify = (items) => L.classifyLines(L.groupLines(items));
const kindOf = (lines, text) => lines.find((l) => l.text === text)?.kind;
const chunksOf = (items, opts = {}) => L.buildChunks({ docId: "d", docTitle: "Doc", lines: L.groupLines(items), maxChars: 200, ...opts });

// ---- mapper ----
test("mapper keeps the pdf.js font id on the layout item when present", () => {
  const out = P.pdfTextItemsToLayoutItems([{ str: "Alpha", transform: [10, 0, 0, 10, 5, 6], width: 20, height: 9, fontName: "F1" }], 2);
  assert.equal(out.length, 1);
  assert.equal(out[0].font, "F1");
  assert.deepEqual({ ...out[0], font: undefined }, { str: "Alpha", x: 5, y: 6, w: 20, h: 9, fontSize: 10, page: 2, font: undefined });
});

test("mapper output has exactly the old keys when the pdf.js item has no font name", () => {
  const out = P.pdfTextItemsToLayoutItems([{ str: "Alpha", transform: [10, 0, 0, 10, 5, 6], width: 20, height: 9 }], 1);
  assert.deepEqual(Object.keys(out[0]).sort(), ["fontSize", "h", "page", "str", "w", "x", "y"]);
});

test("a grouped line carries one font id only when all its items share it", () => {
  const same = L.groupLines([item("Alpha", 50, 700, 1, 10, ALT), item("Beta", 90, 700, 1, 10, ALT)]);
  assert.equal(same[0].font, ALT);
  const mixed = L.groupLines([item("Alpha", 50, 700, 1, 10, ALT), item("Beta", 90, 700, 1, 10, BODY)]);
  assert.equal(mixed[0].font, undefined);
  const none = L.groupLines([item("Alpha", 50, 700, 1, 10)]);
  assert.equal("font" in none[0], false);
});

// ---- heading signals ----
test("T1 a short line in a non-body font at body size is a heading and becomes the section", () => {
  const items = page(1, [...body(6), "Alpha Terms", ...body(6)]);
  const lines = classify(items);
  assert.equal(kindOf(lines, "Alpha Terms"), "heading");
  const chunks = chunksOf(items);
  assert.equal(chunks[chunks.length - 1].section, "Alpha Terms");
});

test("T2 a non-body-font line longer than the length cap stays text", () => {
  const long = `${unique(1)} ${unique(2)} ${unique(3)} ${unique(4)}`.replace(/\.$/, "");
  assert.ok(long.length > 130, `fixture too short: ${long.length}`);
  const items = page(1, [...body(6), long, ...body(6)]);
  assert.equal(kindOf(classify(items), long), "text");
});

test("T3 a line mixing the body font and another font stays text", () => {
  const items = [
    ...page(1, [...body(6)]),
    item("Label here", 50, 600, 1, 10, ALT),
    item("and then a sentence continues", 105, 600, 1, 10, BODY),
    ...page(2, body(6)),
  ];
  const lines = classify(items);
  const mixed = lines.find((l) => l.text.startsWith("Label here"));
  assert.equal(mixed.kind, "text");
});

test("T4 numbering: multi-level number plus capitalised words is a heading without font information", () => {
  const items = [
    ...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)),
    item("2.3 Gamma Delta", 50, 660, 1, 10),
    item("3.5 million units were sold earlier", 50, 646, 1, 10),
    item("4. Pay within the agreed term.", 50, 632, 1, 10),
    item("5. Epsilon", 50, 618, 1, 10),
  ];
  const lines = classify(items);
  assert.equal(kindOf(lines, "2.3 Gamma Delta"), "heading");
  assert.equal(kindOf(lines, "3.5 million units were sold earlier"), "text");
  assert.equal(kindOf(lines, "4. Pay within the agreed term."), "text");
  assert.equal(kindOf(lines, "5. Epsilon"), "text", "single-level number alone is not enough");
});

test("T4b a single-level number line in a non-body font is a heading", () => {
  const items = page(1, [...body(6), "5. Epsilon", ...body(4)]);
  assert.equal(kindOf(classify(items), "5. Epsilon"), "heading");
});

test("T5 numbering depth nests and resets", () => {
  const items = page(1, [...body(6), "1. Alpha", ...body(4), "1.1 Beta", ...body(4), "1.2 Gamma", ...body(4), "2. Delta", ...body(4)]);
  const chunks = chunksOf(items, { maxChars: 60 });
  const sections = [...new Set(chunks.map((c) => c.section))];
  assert.deepEqual(sections.filter(Boolean), ["1. Alpha", "1. Alpha > 1.1 Beta", "1. Alpha > 1.2 Gamma", "2. Delta"]);
});

test("T6 a one-off oversized style does not become the section when recurring heading styles exist", () => {
  const items = [
    ...page(1, [{ str: "Cover Alpha", size: 20, font: BODY }, "Beta One", ...body(6)]),
    ...page(2, ["Beta Two", ...body(6)]),
    ...page(3, ["Beta Three", ...body(6)]),
  ];
  const chunks = chunksOf(items);
  assert.ok(chunks.length >= 3);
  for (const c of chunks) assert.ok(!c.section.includes("Cover Alpha"), `leaked: ${c.section}`);
  assert.deepEqual([...new Set(chunks.map((c) => c.section))], ["Beta One", "Beta Two", "Beta Three"]);
});

test("T7 a page where many two-cell lines would be headings gets none (table-header fragments)", () => {
  const items = [];
  for (let i = 0; i < 6; i++) items.push(bodyLine(i, 760 - i * 28), item(`Short Note ${"ab".repeat(i + 1)}`, 50, 746 - i * 28, 1, 10, ALT), item(`Other ${"cd".repeat(i + 1)}`, 300, 746 - i * 28, 1, 10, ALT));
  const lines = classify(items);
  assert.equal(lines.filter((l) => l.kind === "heading").length, 0);
});

test("T8 size-only documents behave as before (no font information)", () => {
  const mk = (str, y, size, page) => item(str, 50, y, page, size);
  const items = [
    mk("Big One", 780, 16, 1), mk("Small One", 760, 13, 1), mk(unique(1), 740, 10, 1), mk(unique(2), 726, 10, 1),
    mk("Big Two", 780, 16, 2), mk("Small Two", 760, 13, 2), mk(unique(3), 740, 10, 2), mk(unique(4), 726, 10, 2),
  ];
  const chunks = chunksOf(items);
  assert.deepEqual(chunks.map((c) => c.section), ["Big One > Small One", "Big Two > Small Two"]);
});

test("T9 table header and row lines are never headings, even in a distinct font", () => {
  const t = (s, x, y) => item(s, x, y, 1, 10, ALT);
  const items = [
    ...Array.from({ length: 6 }, (_, i) => bodyLine(i, 760 - i * 14)),
    t("Metric", 50, 600), t("Starter", 200, 600), t("Advanced", 350, 600),
    t("Requests", 50, 586), t("12", 200, 586), t("24", 350, 586),
    t("Storage", 50, 572), t("18", 200, 572), t("36", 350, 572),
  ];
  const kinds = classify(items).filter((l) => l.font === ALT).map((l) => l.kind);
  assert.ok(kinds.length >= 3);
  assert.ok(kinds.every((k) => k === "table_header" || k === "table_row"), kinds.join());
});

test("T10 the body font is the font with most characters in long lines", () => {
  const swap = (font) => [
    ...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10, font)),
    item("Short Mark", 50, 660, 1, 10, font === BODY ? ALT : BODY),
  ];
  assert.equal(kindOf(classify(swap(BODY)), "Short Mark"), "heading");
  assert.equal(kindOf(classify(swap(ALT)), "Short Mark"), "heading");
  const same = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10, BODY)), item("Short Mark", 50, 660, 1, 10, BODY)];
  assert.equal(kindOf(classify(same), "Short Mark"), "text");
  const nofont = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)), item("Short Mark", 50, 660, 1, 10, ALT)];
  assert.equal(kindOf(classify(nofont), "Short Mark"), "text", "lines are never distinct when the body font is unknown");
});

test("T11 a non-body-font line set smaller than the body text stays text", () => {
  const items = [
    ...Array.from({ length: 6 }, (_, i) => bodyLine(i, 760 - i * 14)),
    item("Small Note", 50, 660, 1, 7, ALT),
  ];
  assert.equal(kindOf(classify(items), "Small Note"), "text");
});

test("T12 a numbered line that ends like a sentence stays text", () => {
  const items = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)), item("3.2 Sentence ends right here.", 50, 660, 1, 10)];
  assert.equal(kindOf(classify(items), "3.2 Sentence ends right here."), "text");
});

test("T13 a non-body-font line ending in a comma or semicolon stays text", () => {
  const items = page(1, [...body(10), "Alpha Beta,", "Gamma Delta;", ...body(4)]);
  const lines = classify(items);
  assert.equal(kindOf(lines, "Alpha Beta,"), "text");
  assert.equal(kindOf(lines, "Gamma Delta;"), "text");
});

test("T14 a non-body-font line without any letter stays text", () => {
  const items = page(1, [...body(10), "* * *", "-----", ...body(4)]);
  const lines = classify(items);
  assert.equal(kindOf(lines, "* * *"), "text");
  assert.equal(kindOf(lines, "-----"), "text");
});

test("T6b a big style that repeats only on one page (a cover) is ignored when styles recur across pages", () => {
  const items = [
    ...page(1, [{ str: "Cover Mark Alpha", size: 20, font: BODY }, { str: "Cover Mark Beta", size: 20, font: BODY }, { str: "Cover Note Gamma", size: 13, font: BODY }, { str: "Cover Note Delta", size: 13, font: BODY }, "Beta One", ...body(6)]),
    ...page(2, ["Beta Two", ...body(6)]),
    ...page(3, ["Beta Three", ...body(6)]),
  ];
  const chunks = chunksOf(items);
  assert.ok(chunks.length >= 3);
  for (const c of chunks) assert.ok(!c.section.includes("Cover"), `cover text leaked into the section: ${c.section}`);
  assert.deepEqual([...new Set(chunks.map((c) => c.section))], ["Beta One", "Beta Two", "Beta Three"]);
});

test("T6c when no heading style spans two pages, every heading is kept (short documents)", () => {
  const items = page(1, ["Alpha Title", ...body(3), "Beta Part", ...body(3)]);
  const chunks = chunksOf(items);
  assert.deepEqual([...new Set(chunks.map((c) => c.section))], ["Alpha Title", "Beta Part"]);
});

test("T7b mixed-font documents (another font carries a large share of the text) do not use the font signal", () => {
  const items = [];
  for (let i = 0; i < 10; i++) items.push(bodyLine(i, 760 - i * 14));
  for (let i = 0; i < 14; i++) items.push(bodyLine(20 + i, 600 - i * 14, 1, ALT));
  items.push(...page(2, [...body(4), "Short Mark", ...body(4)]));
  assert.equal(kindOf(classify(items), "Short Mark"), "text");
  const control = [...items.filter((i) => i.page === 2), ...Array.from({ length: 10 }, (_, i) => bodyLine(i, 760 - i * 14, 1))];
  assert.equal(kindOf(classify(control), "Short Mark"), "heading", "same line is a heading when fonts are not mixed");
});

test("T4c a dotted number followed by a lowercase word is not a heading even if later words are capitalised", () => {
  const items = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)), item("3.5 million Units Sold Earlier", 50, 660, 1, 10)];
  assert.equal(kindOf(classify(items), "3.5 million Units Sold Earlier"), "text");
});

test("T12b a title-case numbered line that ends with a full stop is still text", () => {
  const items = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)), item("3.2 Title Case Sentence Here.", 50, 660, 1, 10)];
  assert.equal(kindOf(classify(items), "3.2 Title Case Sentence Here."), "text");
  const ok = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)), item("3.2 Title Case Sentence Here", 50, 660, 1, 10)];
  assert.equal(kindOf(classify(ok), "3.2 Title Case Sentence Here"), "heading");
});

test("T15 text of a font or number heading stays in the chunk; text of a size heading does not", () => {
  const items = [
    ...page(1, [...body(6), "Alpha Terms", ...body(2)]),
    ...page(2, [{ str: "Big Title", size: 16, font: BODY }, ...body(2)]),
  ];
  const chunks = chunksOf(items);
  assert.ok(chunks.some((c) => c.text.startsWith("Alpha Terms")), "font heading text must stay searchable");
  assert.ok(!chunks.some((c) => c.text.includes("Big Title")), "size heading text is not repeated in the chunk");
});

test("T16 a numbered run-in label uses the part before the colon as the section and keeps the whole line", () => {
  const clause = "3.1 ALPHA TERM: means something long that continues on this same line";
  const items = page(1, [...body(6), clause, ...body(3)]);
  const lines = classify(items);
  assert.equal(kindOf(lines, clause), "heading");
  const chunks = chunksOf(items);
  const last = chunks[chunks.length - 1];
  assert.equal(last.section, "3.1 ALPHA TERM");
  assert.ok(last.text.startsWith(clause));
});

test("T17 a numbered line that reads like a sentence is not a heading", () => {
  const items = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)), item("7.7 The company shall not pay any amount under this agreement for", 50, 660, 1, 10)];
  assert.equal(kindOf(classify(items), "7.7 The company shall not pay any amount under this agreement for"), "text");
});

test("T18 a crowded page demotes two-cell font lines; single-cell headings and a sparse page keep theirs", () => {
  const two = (t, u, y) => [item(t, 50, y, 1, 10, ALT), item(u, 300, y, 1, 10, ALT)];
  const crowded = [...page(1, body(2)), ...two("Mark One", "Mark Uno", 700), ...two("Mark Two", "Mark Dos", 686), ...two("Mark Three", "Mark Tres", 672), ...two("Mark Four", "Mark Cuatro", 658), ...page(1, body(1)).map((i) => ({ ...i, y: 640 }))];
  const sparse = page(2, [...body(12), "Mark Five", ...body(12)]);
  const lines = classify([...crowded, ...sparse, ...page(3, body(12))]);
  assert.equal(lines.filter((l) => l.page === 1 && l.kind === "heading").length, 0);
  assert.equal(kindOf(lines, "Mark Five"), "heading");
});

test("T19 the label cut at a colon applies to font and number headings only, not to size headings", () => {
  const mk = (str, y, size, page) => item(str, 50, y, page, size);
  const items = [
    mk("Part Alpha: Summary", 780, 16, 1), mk(unique(1), 760, 10, 1), mk(unique(2), 746, 10, 1),
    mk("Part Beta: Summary", 780, 16, 2), mk(unique(3), 760, 10, 2), mk(unique(4), 746, 10, 2),
  ];
  assert.deepEqual(chunksOf(items).map((c) => c.section), ["Part Alpha: Summary", "Part Beta: Summary"]);
});

test("fontProfile reports the body font, the other-font share of characters and whether the font signal is on", () => {
  const items = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10, BODY)), item("Short Mark", 50, 660, 1, 10, ALT)];
  const profile = L.fontProfile(L.groupLines(items));
  assert.equal(profile.bodyFont, BODY);
  assert.equal(profile.signalOn, true);
  assert.ok(profile.otherShare > 0 && profile.otherShare < 0.1);
});

test("T20 a page full of numbered clauses keeps its headings (the crowded-page guard is for font emphasis only)", () => {
  const clauses = ["3.1 ALPHA TERM: means one thing here", "3.2 BRAVO TERM: means another thing here", "3.3 CHARLIE TERM: means a third thing here", "3.4 DELTA TERM: means a fourth thing here", "3.5 ECHO TERM: means a fifth thing here"];
  const items = [...clauses.map((c, i) => item(c, 50, 760 - i * 14, 1, 10)), ...Array.from({ length: 2 }, (_, i) => item(unique(i), 50, 680 - i * 14, 1, 10))];
  assert.equal(classify(items).filter((l) => l.kind === "heading" && l.headingBy === "number").length, 5);
});

test("T21 a long numbered clause with a short label before a colon is a heading; the cap applies to the label", () => {
  const long = `3.7 ALPHA TERM: means ${"a clause that keeps going and going ".repeat(4)}and ends here.`;
  assert.ok(long.length > 120);
  const items = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)), item(long, 50, 660, 1, 10)];
  const lines = classify(items);
  assert.equal(kindOf(lines, long), "heading");
  const chunks = chunksOf(items, { maxChars: 4000 });
  assert.equal(chunks[chunks.length - 1].section, "3.7 ALPHA TERM");
  assert.ok(chunks[chunks.length - 1].text.includes("and ends here."));
});

test("T22 a long numbered line without a short label stays text", () => {
  const long = `3.7 Gamma Delta ${"words that keep going and going ".repeat(4)}`.trim();
  assert.ok(long.length > 100);
  const items = [...Array.from({ length: 6 }, (_, i) => item(unique(i), 50, 760 - i * 14, 1, 10)), item(long, 50, 660, 1, 10)];
  assert.equal(kindOf(classify(items), long), "text");
});

// ---- wrapped paragraph fragments in a distinct font must not become headings ----
const lower = (str, y) => item(str, 50, y, 1, 10, BODY);

test("T23 a non-body-font line that ends with a full stop stays text", () => {
  const items = page(1, [...body(8), "Alpha Beta Gamma Delta.", ...body(4)]);
  assert.equal(kindOf(classify(items), "Alpha Beta Gamma Delta."), "text");
});

test("T24 a distinct-font paragraph of four or more lines is not a run of headings; a short wrapped title is", () => {
  const fragment = "Alpha beta gamma delta epsilon zeta";
  const para = [...page(1, [...body(8), fragment]), item("continues after the break and goes on here today", 50, 634, 1, 10, ALT), item("then it finishes the sentence and stops now", 50, 620, 1, 10, ALT), item("and a last lowercase line closes the paragraph", 50, 606, 1, 10, ALT), ...page(1, [])];
  assert.equal(kindOf(classify(para), fragment), "text");
  const title = [...page(1, [...body(8), fragment]), item("continues after the break and ends", 50, 634, 1, 10, ALT), lower("The body starts again here with a capital letter", 620), ...page(1, [])];
  assert.equal(kindOf(classify(title), fragment), "heading", "a two-line wrapped title is a heading");
});

test("T25 a short non-body-font label followed by a lowercase line is still a heading", () => {
  const items = [...page(1, [...body(8), "Alpha Beta"]), lower("continues after the label and then goes on for a while here", 600)];
  assert.equal(kindOf(classify(items), "Alpha Beta"), "heading");
});

test("T26 a lowercase-start non-body-font line that continues the previous line is text; after a finished sentence it is a heading", () => {
  const frag = (prevText) => [...Array.from({ length: 8 }, (_, i) => bodyLine(i, 760 - i * 14)), lower(prevText, 640), item("iAlpha Beta", 50, 626, 1, 10, ALT), ...Array.from({ length: 4 }, (_, i) => bodyLine(20 + i, 612 - i * 14))];
  assert.equal(kindOf(classify(frag("the previous line has no ending and simply keeps on going")), "iAlpha Beta"), "text");
  assert.equal(kindOf(classify(frag("the previous line is a finished sentence.")), "iAlpha Beta"), "heading");
});
