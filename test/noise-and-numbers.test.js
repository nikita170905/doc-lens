// Watermarks, footnote markers, single-level numbered headings, crowded pages, multi-line headings.
// Synthetic fixtures with made-up words.
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../public/js/core/layout.js";
import * as P from "../public/js/core/pdftext.js";

const BODY = "fB";
const ALT = "fH";
const it = (str, x, y, size = 10, page = 1, font) => ({ str, x, y, w: str.length * 5, h: size, fontSize: size, page, ...(font ? { font } : {}) });
const ADJ = ["amber", "basalt", "cobalt", "dusky", "ember", "fallow", "glacial", "hollow", "ivory", "jasper"];
const unique = (k) => `The ${ADJ[k % 10]} ${ADJ[(k + 4) % 10]} stayed calm all day long and quiet.`;
const bodyLines = (n, top = 760, page = 1) => Array.from({ length: n }, (_, i) => it(unique(i), 50, top - i * 14, 10, page, BODY));
const classify = (items) => L.classifyLines(L.groupLines(items));
const kindOf = (lines, text) => lines.find((l) => l.text === text)?.kind;
const pdfItem = (str, a, b, c, d, x, y, w = 40) => ({ str, transform: [a, b, c, d, x, y], width: w, height: Math.hypot(c, d), fontName: "f1" });

// ---- watermark: rotated text on a mostly horizontal page ----
test("W1 rotated minority text (a diagonal watermark) is dropped by the mapper", () => {
  const items = [
    ...Array.from({ length: 8 }, (_, i) => pdfItem(`Plain horizontal body line number ${i} here`, 10, 0, 0, 10, 50, 700 - i * 14, 220)),
    pdfItem("Stamp", 19.8, 19.8, -19.8, 19.8, 250, 360, 130),
  ];
  const out = P.pdfTextItemsToLayoutItems(items, 1);
  assert.equal(out.length, 8);
  assert.ok(out.every((i) => !i.str.includes("Stamp")));
});

test("W2 a page whose text is all rotated is kept", () => {
  const items = Array.from({ length: 6 }, (_, i) => pdfItem(`Rotated page line ${i} text`, 0, 10, -10, 0, 300 - i * 14, 100, 150));
  assert.equal(P.pdfTextItemsToLayoutItems(items, 1).length, 6);
});

test("W3 slightly skewed text is kept", () => {
  const skew = Array.from({ length: 6 }, (_, i) => pdfItem(`Skewed scan line ${i} text`, 9.99, 0.35, -0.35, 9.99, 50, 700 - i * 14, 150));
  assert.equal(P.pdfTextItemsToLayoutItems(skew, 1).length, 6);
});

test("W4 the majority orientation of a page is kept", () => {
  const items = [
    ...Array.from({ length: 3 }, (_, i) => pdfItem(`Horizontal line ${i} short`, 10, 0, 0, 10, 50, 700 - i * 14, 120)),
    ...Array.from({ length: 6 }, (_, i) => pdfItem(`Rotated long line number ${i} of the page`, 0, 10, -10, 0, 20 + i * 14, 100, 300)),
  ];
  const out = P.pdfTextItemsToLayoutItems(items, 1);
  assert.equal(out.length, 6, "the majority orientation is kept, the minority is dropped");
  assert.ok(out.every((i) => i.str.startsWith("Rotated")));
});

test("W5 ordinary horizontal items map exactly as before", () => {
  const out = P.pdfTextItemsToLayoutItems([pdfItem("Alpha", 10, 0, 0, 10, 5, 6, 20)], 2);
  assert.deepEqual(Object.keys(out[0]).sort(), ["font", "fontSize", "h", "page", "str", "w", "x", "y"]);
});

// ---- footnote markers ----
const marked = (marker, text, size = 12) => [
  it(marker, 50, 704, size * 0.67, 1, BODY),
  it(text, 53.6, 700, size, 1, BODY),
];

test("M1 a raised, smaller roman-numeral marker glued to the start of a line is dropped", () => {
  const lines = L.groupLines([...marked("ii", "Card-issuers may issue business cards")]);
  assert.equal(lines[0].text, "Card-issuers may issue business cards");
});

test("M2 a raised digit marker inside a line is dropped and the words stay apart", () => {
  const lines = L.groupLines([it("revenue", 50, 700, 12, 1, BODY), it("1", 85.5, 704, 8, 1, BODY), it("grew in the period", 91, 700, 12, 1, BODY)]);
  assert.equal(lines[0].text, "revenue grew in the period");
});

test("M3 a small raised ordinal suffix (not a roman numeral or digit) is kept", () => {
  const lines = L.groupLines([it("The date was March 31", 50, 700, 12, 1, BODY), it("st", 150, 704, 8, 1, BODY), it(" of the year", 156, 700, 12, 1, BODY)]);
  assert.match(lines[0].text, /31\s?st/);
});

test("M4 small text on the same baseline is kept", () => {
  const lines = L.groupLines([it("Alpha item", 50, 700, 12, 1, BODY), it("ii", 200, 700, 8, 1, BODY)]);
  assert.match(lines[0].text, /ii/);
});

test("M5 a roman numeral of normal size is kept", () => {
  const lines = L.groupLines([it("ii.", 50, 700, 12, 1, BODY), it("Add-on card means a card", 80, 700, 12, 1, BODY)]);
  assert.match(lines[0].text, /^ii\./);
});

test("M6 a heading keeps its text without the marker", () => {
  const items = [...bodyLines(8), it("xvi", 50, 574, 8, 1, ALT), it("Co-branding with card-issuers", 62, 570, 12, 1, ALT)];
  const line = L.groupLines(items).find((l) => l.text.includes("Co-branding"));
  assert.equal(line.text, "Co-branding with card-issuers");
});

// ---- single-level numbered headings ----
const numbered = (text) => classify([...bodyLines(8), it(text, 50, 600, 10, 1), ...bodyLines(3, 560)]);

test("N1 a single-level numbered title with an all-caps label, a colon, or three title-case words is a heading", () => {
  for (const text of ["6. GENERAL EXCLUSIONS:", "4. EXCLUSIONS: Applicable to Section One", "28. Nomination:", "5. Exclusions Applicable to Section-II", "7. Conditions Applicable to Section I and II", "8. CLAIM SETTLEMENT (provision for Penal Interest):"]) {
    assert.equal(kindOf(numbered(text), text), "heading", text);
  }
});

test("N2 numbered list items and sentences stay text", () => {
  for (const text of ["1. Chemotherapy/Radiotherapy charges", "2. Nebulization", "10. Surgery Charges", "11. OT charges including OT gas, equipment charges", "1. on account of intentional self-injury", "2. Whilst under the influence of intoxicating liquor or drugs", "4. The Company shall pay the amount within thirty days"]) {
    assert.equal(kindOf(numbered(text), text), "text", text);
  }
});

test("N3 a numbered title that ends like a sentence or is too long stays text", () => {
  assert.equal(kindOf(numbered("5. Exclusions Applicable to Section-II."), "5. Exclusions Applicable to Section-II."), "text");
  const long = `9. ${"Alpha Beta Gamma ".repeat(6)}Delta`;
  assert.equal(kindOf(numbered(long), long), "text");
});

// ---- crowded pages ----
test("G1 single-cell font headings on a dense page keep their heading status", () => {
  const items = [...bodyLines(6), ...["Alpha One", "Beta Two", "Gamma Three", "Delta Four", "Echo Five"].map((t, i) => it(t, 50, 660 - i * 14, 10, 1, ALT)), ...bodyLines(3, 580)];
  const lines = classify(items);
  assert.equal(lines.filter((l) => l.kind === "heading").length, 5);
});

test("G2 two-cell font lines on a dense page are demoted (table-header fragments)", () => {
  const two = (a, b, y) => [it(a, 50, y, 10, 1, ALT), it(b, 300, y, 10, 1, ALT)];
  const items = [...bodyLines(6), ...two("Alpha One", "Beta Two", 660), ...two("Gamma Three", "Delta Four", 646), ...two("Echo Five", "Foxtrot Six", 632), ...two("Golf Seven", "Hotel Eight", 618), ...bodyLines(3, 580)];
  assert.equal(classify(items).filter((l) => l.kind === "heading").length, 0);
});

// ---- multi-line headings ----
test("L1 a heading that wraps onto a second line of the same style continues as one heading", () => {
  const items = [...bodyLines(6), it("CHAPTER – II", 50, 660, 12, 1, ALT), it("CONDUCT OF BUSINESS", 50, 646, 12, 1, ALT), ...bodyLines(4, 600)];
  const lines = classify(items);
  assert.equal(lines.find((l) => l.text === "CONDUCT OF BUSINESS").continues, true);
  const chunks = L.buildChunks({ docId: "d", docTitle: "Doc", lines: L.groupLines(items), maxChars: 200 });
  assert.equal(chunks[chunks.length - 1].section, "CHAPTER – II CONDUCT OF BUSINESS");
});

test("L2 a mixed-case line after an all-caps line does not continue it, nor does a numbered line", () => {
  const items = [...bodyLines(6), it("PART I", 50, 660, 12, 1, ALT), it("Item One Business", 50, 646, 12, 1, ALT), it("1. Second Title Here", 50, 632, 12, 1, ALT), ...bodyLines(4, 600)];
  const lines = classify(items);
  assert.ok(lines.filter((l) => l.kind === "heading").every((l) => !l.continues));
});

test("L3 two same-style headings separated by a normal gap stay separate", () => {
  const items = [...bodyLines(6), it("ALPHA TITLE", 50, 660, 12, 1, ALT), it("BETA TITLE", 50, 630, 12, 1, ALT), ...bodyLines(4, 590)];
  assert.ok(classify(items).every((l) => !l.continues));
});

test("L4 a lowercase continuation of a heading line continues it", () => {
  const items = [...bodyLines(6), it("Alpha Beta Gamma", 50, 660, 12, 1, ALT), it("and delta", 50, 646, 12, 1, ALT), ...bodyLines(4, 600)];
  assert.equal(classify(items).find((l) => l.text === "and delta").continues, true);
});

test("N7 a short numbered line with an all-caps label before a colon is a heading; the same words in title case are not", () => {
  assert.equal(kindOf(numbered("5. DEFINITIONS: Terms"), "5. DEFINITIONS: Terms"), "heading");
  assert.equal(kindOf(numbered("5. Definitions: Terms"), "5. Definitions: Terms"), "text");
});

test("G3 a few two-cell font lines among single-cell headings are not enough to demote anything", () => {
  const two = (a, b, y) => [it(a, 50, y, 10, 1, ALT), it(b, 300, y, 10, 1, ALT)];
  const items = [...bodyLines(5), ...two("Alpha One", "Beta Two", 680), ...two("Gamma Three", "Delta Four", 666), it("Echo Five", 50, 652, 10, 1, ALT), it("Foxtrot Six", 50, 638, 10, 1, ALT), it("Golf Seven", 50, 624, 10, 1, ALT), ...bodyLines(3, 590)];
  const lines = classify(items);
  assert.equal(lines.filter((l) => l.kind === "heading").length, 5);
});

test("G4 when two-cell font lines are demoted, single-cell headings on the same page stay", () => {
  const two = (a, b, y) => [it(a, 50, y, 10, 1, ALT), it(b, 300, y, 10, 1, ALT)];
  const items = [...bodyLines(6), ...two("Alpha One", "Beta Two", 676), ...two("Gamma Three", "Delta Four", 662), ...two("Echo Five", "Foxtrot Six", 648), ...two("Golf Seven", "Hotel Eight", 634), it("Single Heading", 50, 620, 10, 1, ALT), ...bodyLines(4, 590)];
  const lines = classify(items);
  assert.equal(kindOf(lines, "Single Heading"), "heading");
  assert.equal(lines.filter((l) => l.kind === "heading" && l.cells.length > 1).length, 0);
});

test("M7 a raised roman numeral of normal size is kept", () => {
  const lines = L.groupLines([it("Alpha item here", 50, 700, 12, 1, BODY), it("ii", 140, 704, 12, 1, BODY), it(" and more words", 152, 700, 12, 1, BODY)]);
  assert.match(lines[0].text, /ii/);
});

test("W6 text a few degrees off the page direction is kept alongside the main text", () => {
  const items = [
    ...Array.from({ length: 5 }, (_, i) => pdfItem(`Level body line number ${i} here`, 10, 0, 0, 10, 50, 700 - i * 14, 200)),
    ...Array.from({ length: 2 }, (_, i) => pdfItem(`Tilted twelve degrees ${i}`, 9.78, 2.08, -2.08, 9.78, 50, 600 - i * 14, 120)),
  ];
  assert.equal(P.pdfTextItemsToLayoutItems(items, 1).length, 7);
});

test("L7 a caps line in another style right below a caps heading is not a continuation", () => {
  const items = [...bodyLines(6), it("ALPHA TITLE", 50, 660, 12, 1, ALT), it("FOLLOWING BODY LINE IN CAPITALS", 50, 646, 10, 1, BODY), ...bodyLines(4, 620)];
  assert.ok(classify(items).every((l) => !l.continues));
});

test("L8 an all-caps numbered line does not continue the heading above it", () => {
  const items = [...bodyLines(6), it("PART ONE", 50, 660, 12, 1, ALT), it("1. SECOND TITLE", 50, 646, 12, 1, ALT), ...bodyLines(4, 600)];
  assert.ok(classify(items).every((l) => !l.continues));
});

test("L9 a heading that ends like a sentence is not continued", () => {
  const mk = (str, y, size) => it(str, 50, y, size, 1, BODY);
  const items = [...bodyLines(6), mk("ALPHA TITLE.", 660, 16), mk("BETA LINE", 640, 16), ...bodyLines(4, 600)];
  assert.ok(classify(items).every((l) => !l.continues));
});

test("M8 only marker-like text is removed: a small raised ordinal suffix stays even when a real marker is on the line", () => {
  const lines = L.groupLines([it("The date was March 31", 50, 700, 12, 1, BODY), it("st", 150, 704, 8, 1, BODY), it(" of the year", 156, 700, 12, 1, BODY), it("ii", 200, 704, 8, 1, BODY), it(" and then more text follows here", 206, 700, 12, 1, BODY)]);
  assert.match(lines[0].text, /31\s?st/);
  assert.ok(!/\bii\b/.test(lines[0].text), lines[0].text);
});

test("N8 a numbered line that carries several number-bearing words (a table row) is not a heading", () => {
  for (const text of ["3. DBR.No.FSD.BC.18/24.01.0 July 1, 2015 Master Circular", "8. DBOD.FSD.BC.No.25/24.01 July 9, 2010 Credit Card Operations"]) {
    assert.equal(kindOf(numbered(text), text), "text", text);
  }
  assert.equal(kindOf(numbered("6. GENERAL EXCLUSIONS:"), "6. GENERAL EXCLUSIONS:"), "heading");
});

test("L10 a bold question that wraps onto a lowercase second line is one heading", () => {
  const items = [...bodyLines(6), it("Query 2. Can a card be issued to other loan accounts such as overdraft facility, cash", 50, 660, 10, 1, ALT), it("credit facility, working capital loan, etc.?", 50, 648, 10, 1, ALT), ...bodyLines(4, 600)];
  const lines = classify(items);
  assert.equal(kindOf(lines, "Query 2. Can a card be issued to other loan accounts such as overdraft facility, cash"), "heading");
  assert.equal(lines.find((l) => l.text.startsWith("credit facility")).continues, true);
});

test("N9 one number-bearing word in a numbered title is fine", () => {
  assert.equal(kindOf(numbered("7. ANNUAL REPORT 2024:"), "7. ANNUAL REPORT 2024:"), "heading");
});

test("R5 lowercase lines far below a distinct-font line are not its paragraph", () => {
  const frag = "Alpha beta gamma delta epsilon zeta";
  const items = [...bodyLines(8), it(frag, 50, 640, 10, 1, ALT), it("continues somewhere else on the page entirely", 50, 560, 10, 1, ALT), it("and one more lowercase line down there", 50, 500, 10, 1, ALT), ...bodyLines(3, 450)];
  assert.equal(kindOf(classify(items), frag), "heading");
});

test("R6 a distinct-font paragraph set at 1.7 line spacing is still one run", () => {
  const frag = "Alpha beta gamma delta epsilon zeta";
  const items = [...bodyLines(8), it(frag, 50, 640, 10, 1, ALT), it("continues after the break and goes on here today", 50, 623, 10, 1, ALT), it("then it finishes the sentence and stops now", 50, 606, 10, 1, ALT), it("and a last lowercase line closes the paragraph", 50, 589, 10, 1, ALT), ...bodyLines(3, 540)];
  assert.equal(kindOf(classify(items), frag), "text");
});

test("R7 a three-line wrapped bold title is a heading with two continuation lines", () => {
  const first = "Query 8. In reference to Para ten of the MD, what are the transactions that";
  const items = [...bodyLines(8), it(first, 50, 640, 10, 1, ALT), it("are eligible to be adjusted towards the outstanding dues and", 50, 628, 10, 1, ALT), it("credited to the bank account of the cardholder?", 50, 616, 10, 1, ALT), ...bodyLines(3, 580)];
  const lines = classify(items);
  assert.equal(kindOf(lines, first), "heading");
  assert.equal(lines.filter((l) => l.continues).length, 2);
});

// ---- bare-number list items in a distinct font (procedure lists) versus real numbered titles ----
const fontLine = (text) => classify([...bodyLines(8), it(text, 50, 600, 10, 1, ALT), ...bodyLines(3, 560)]);

test("B1 a bare-number list item in a distinct font is not a heading", () => {
  for (const text of ["1 Stapedotomy", "33 Free skin transplantation, donor site", "9 Incision of the mastoid process and middle ear", "4 Myringoplasty (Type -I Tympanoplasty", "42 Partial glossectomy"]) {
    assert.equal(kindOf(fontLine(text), text), "text", text);
  }
});

test("B2 a bare-number title with a colon, an all-caps label or title-case words is a heading", () => {
  for (const text of ["3 DEFINITIONS:", "1 Section – I HOSPITALISATION EXPENSES", "2 Terms Of Service Overview"]) {
    assert.equal(kindOf(fontLine(text), text), "heading", text);
  }
});

test("B3 a four-digit year at the start is not a bare number", () => {
  assert.equal(kindOf(fontLine("2022 Annual results summary"), "2022 Annual results summary"), "heading");
});

test("C1 a numbered all-caps one-word title is a heading, a very short one is not", () => {
  assert.equal(kindOf(numbered("11.A. MULTIPLEPOLICIES"), "11.A. MULTIPLEPOLICIES"), "heading");
  assert.equal(kindOf(numbered("3. OT"), "3. OT"), "text");
  assert.equal(kindOf(numbered("2. Nebulization"), "2. Nebulization"), "text");
});
