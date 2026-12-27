// SYNTHETIC fixtures: a heading wrapped onto a second title-case line.
import test from "node:test";
import assert from "node:assert/strict";
import { buildChunks, groupLines } from "../public/js/core/layout.js";

function sections(size, font, leading) {
  let y = 760;
  const line = (str, s, f, gap = 14) => {
    y -= gap;
    return { str, x: 50, y, w: str.length * 5, h: s, fontSize: s, page: 1, font: f };
  };
  const body = () => Array.from({ length: 5 }, (_, i) => line(`plain body sentence number ${i} carries on for a good while here.`, 10, "B"));
  const items = [...body(), line("Amber River Terms For The", size, font, 28), line("Second Harbor Group", size, font, leading), ...body()];
  const chunks = buildChunks({ docId: "d", docTitle: "Doc", lines: groupLines(items), maxChars: 200 });
  return [...new Set(chunks.map((c) => c.section).filter(Boolean))];
}
const FULL = "Amber River Terms For The Second Harbor Group";

test("a larger-size heading wrapped in title case is one section", () => {
  assert.deepEqual(sections(14, "H", 16), [FULL]);
});
test("a distinct-font heading wrapped in title case is one section", () => {
  assert.deepEqual(sections(10, "H", 12), [FULL]);
});
test("two headings with a clear gap between them stay separate", () => {
  assert.ok(!sections(14, "H", 30).includes(FULL));
});
