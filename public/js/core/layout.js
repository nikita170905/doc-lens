// Pure layout logic: PDF text items -> lines -> classified lines -> structure-aware chunks.
// pdf.js specifics live in ingest.js; everything here is testable without a PDF.

// Accepts any currency sign, a minus, and brackets on either side of the sign: 12, -5, (1,234), $(12), (Ã¢â€šÂ¹12), 4.5%
const NUMERIC_CELL = /^[-\u2212]?\(?[-\u2212]?\p{Sc}?\(?[-\u2212]?\d[\d,]*(\.\d+)?\)?%?\)?$/u;
const EMPTY_VALUE_CELL = /^\p{Sc}?(?:[\u2013\u2014]|-{1,2})%?$/u; // a dash printed where a table has no value
const YEAR_CELL = /^(19|20)\d{2}$/;
const CURRENCY_SYMBOL = /^\p{Sc}$/u; // a cell that is only a currency symbol
const TRAILING_SYMBOL = /^[%)]+$/; // an item that is only a percent sign or closing bracket
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

// Counts the value cells of a line. A dash counts only beside at least one real number.
function cellCounts(cells) {
  const compact = cells.map((c) => c.replace(/\s/g, ""));
  const numeric = compact.filter((c) => NUMERIC_CELL.test(c)).length;
  const years = cells.filter((c) => YEAR_CELL.test(c)).length;
  const dashes = numeric - years > 0 ? compact.filter((c) => EMPTY_VALUE_CELL.test(c)).length : 0;
  return { years, values: numeric - years + dashes };
}

function isTableRow(line) {
  return Boolean(line) && line.cells.length >= 3 && cellCounts(line.cells).values >= 2;
}

// ---- Headings --------------------------------------------------------------------------------
// A line is a heading when (a) its font size is clearly larger than body text, or (b) all of its text
// uses a font id different from the body font (pdf.js exposes the font id but no bold flag), at about
// body size or larger, or (c) it starts with a multi-level number such as 1.2 followed by a capital letter.
// All three are capped in length. No words are used. Numbering depth (1, 1.1, 1.2.3) refines the level.
const HEADING_MAX_CHARS = 100;
const FONT_MIN_SIZE_RATIO = 0.95; // a distinct font smaller than body text is a note or caption, not a heading
const FONT_SIGNAL_MAX_SHARE = 0.4; // if another font carries more than this share of the characters, fonts are mixed everywhere: ignore the signal
const CROWDED_PAGE_MIN_HEADINGS = 4; // a page with this many font headings AND ...
const CROWDED_PAGE_MAX_SHARE = 0.25; // ... more than this share of its lines is emphasised text, not headings
const NUMBER_HEADING_MIN_CAPITAL_SHARE = 0.6; // words after the number that start with a capital letter
const LABEL_MAX_COLON_INDEX = 80;
const HEADING_WRAP_MAX_LEADING = 1.35; // baseline distance, in font sizes, of a wrapped heading line
const FRAGMENT_RUN_MAX_LEADING = 2.2; // baseline distance, in font sizes, within a paragraph (1.5 spaced text is 1.7 to 1.8)
const FRAGMENT_MIN_RUN = 4; // a paragraph in another font has at least this many lines; a wrapped title has fewer
const FRAGMENT_MIN_WORDS = 4; // a line this long, followed by a lowercase line, is a wrapped fragment
const HEADING_STYLE_MIN_PAGES = 2; // a style found on one page only is a cover or a stray line when other styles span pages
const DOTTED_NUMBER = /^(\d{1,3}(?:\.\d{1,3})+)[.)]?(?:\s|(?=\p{Lu}\p{Ll}))/u;
const NUMBER_PREFIX = /^\d{1,3}(?:\.\d{1,3})*[.)]?\s*(?:[A-Za-z]\.\s*)?/;
const SINGLE_NUMBER_TITLE = /^\d{1,3}\.(?:[A-Za-z]\.)?\s*\p{Lu}/u;
const SINGLE_NUMBER_MAX_CHARS = 80;
const BARE_NUMBER_START = /^\d{1,3}\s+\S/; // "1 Stapedotomy": a number with no dot or bracket
const NUMBERED_CAPS_MIN_LETTERS = 8;
const SINGLE_NUMBER_MAX_DIGIT_WORDS = 2;
const SINGLE_NUMBER_MIN_WORDS = 3; // without a colon or an all-caps label, a numbered title needs this many words
const DOTTED_NUMBER_CAPITAL = /^\d{1,3}(?:\.\d{1,3})+[.)]?(?:\s+\p{Lu}|(?=\p{Lu}\p{Ll}))/u;
const SINGLE_NUMBER = /^(?:\d{1,3}|[A-Za-z]|[IVXLCDMivxlcdm]{1,6})[.)]\s|^\((?:\d{1,3}|[A-Za-z]|[IVXLCDMivxlcdm]{1,6})\)\s/;

// 0 = not numbered, 1 = single level (1. a) (iv)), 2 and more = dotted levels (1.2, 1.2.3).
export function numberDepth(text) {
  const dotted = text.match(DOTTED_NUMBER);
  if (dotted) return Math.min(dotted[1].split(".").length, 9);
  return SINGLE_NUMBER.test(text) ? 1 : 0;
}

// A numbered line is heading-like when its words read like a title (mostly capitalised, or an ALL-CAPS
// label before a colon), not like a wrapped sentence that merely starts with a number.
function titleLike(text) {
  const rest = text.replace(NUMBER_PREFIX, "");
  const lead = rest.split(":")[0];
  if (lead !== rest && !/\p{Ll}/u.test(lead)) return true;
  const words = lead.split(/\s+/).filter((w) => /\p{L}/u.test(w)).slice(0, 8);
  return words.length > 0 && words.filter((w) => /^\p{Lu}/u.test(w)).length / words.length >= NUMBER_HEADING_MIN_CAPITAL_SHARE;
}

// Section label of a heading line. For font and number headings the label stops at a colon, because a
// run-in label is followed by the clause text on the same line (the whole line stays in the chunk).
// Index of the colon that ends a run-in label ("3.1 LABEL: text"), or -1.
function runInLabelEnd(text) {
  const colon = text.indexOf(":");
  return colon >= 3 && colon < text.trim().length - 1 && colon <= LABEL_MAX_COLON_INDEX ? colon : -1;
}

function headingLabel(line) {
  const text = line.text.replace(/\s+/g, " ").trim();
  if (line.headingBy === "size") return text;
  const colon = runInLabelEnd(text);
  return colon >= 0 ? text.slice(0, colon).trim() : text;
}

// Body font = the font with most characters in long lines. The font signal is off when the body font is
// unknown or when another font carries a large share of the characters (non-table lines only).
export function fontProfile(lines) {
  const fontChars = new Map();
  for (const l of lines) if (l.font && l.text.length > 40) fontChars.set(l.font, (fontChars.get(l.font) || 0) + l.text.length);
  let bodyFont = null;
  let bestChars = 0;
  for (const [font, chars] of fontChars) if (chars > bestChars) { bestChars = chars; bodyFont = font; }
  let total = 0;
  let other = 0;
  for (const l of lines) {
    if (!l.font || isTableRow(l)) continue;
    total += l.text.length;
    if (l.font !== bodyFont) other += l.text.length;
  }
  const otherShare = total ? other / total : 0;
  return { bodyFont, otherShare, signalOn: Boolean(bodyFont) && total > 0 && otherShare <= FONT_SIGNAL_MAX_SHARE };
}

// items: [{ str, x, y, w, h, fontSize, page }] in PDF user space (y grows upward).
// ---- Columns ---------------------------------------------------------------------------------
// A page is read as two columns when a vertical gap runs through almost every row, both sides hold a
// large share of the (mostly non-numeric) text, and each side is wide. Tables, label/value lists,
// single columns and short pages fail one of these tests and keep their normal reading order.
const COLUMN_MIN_ROWS = 8;
const COLUMN_MIN_GAP_EM = 1.1; // gap width, in font sizes
const COLUMN_MAX_CROSSING_SHARE = 0.12; // rows allowed to cross the gutter (titles, footers, figures) ...
const COLUMN_MIN_CROSSING_ROWS = 2; // ... but a title and a footer are always allowed
const COLUMN_MIN_SIDE_CHAR_SHARE = 0.3;
const COLUMN_MIN_SIDE_WIDTH_SHARE = 0.3; // average text width of a side, as a share of the text area
const COLUMN_MAX_DIGIT_SHARE = 0.35;
const COLUMN_MIN_SIDE_ROWS = 4;

function clusterRows(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y);
  const rows = [];
  let cur = null;
  for (const it of sorted) {
    const size = it.h || it.fontSize || 10;
    const tol = Math.max(1, (cur ? Math.max(cur.size, size) : size) * 0.55);
    if (cur && Math.abs(cur.y - it.y) <= tol) {
      cur.items.push(it);
      if (size > cur.size) { cur.size = size; cur.y = it.y; }
    } else {
      cur = { y: it.y, size, items: [it] };
      rows.push(cur);
    }
  }
  return rows;
}

function rowCrosses(row, x, minGap) {
  const items = [...row.items].sort((a, b) => a.x - b.x);
  let start = null;
  let end = null;
  for (const it of items) {
    if (start === null) { start = it.x; end = it.x + it.w; continue; }
    if (it.x - end < minGap) { end = Math.max(end, it.x + it.w); continue; }
    if (start < x && x < end) return true;
    start = it.x;
    end = it.x + it.w;
  }
  return start !== null && start < x && x < end;
}

function findGutter(rows, items) {
  if (rows.length < COLUMN_MIN_ROWS) return null;
  const em = median(items.map((i) => i.fontSize || i.h || 10));
  const minGap = COLUMN_MIN_GAP_EM * em;
  const minX = Math.min(...items.map((i) => i.x));
  const maxX = Math.max(...items.map((i) => i.x + i.w));
  const width = maxX - minX;
  if (width < 20 * em) return null;
  const lo = Math.floor(minX + 0.25 * width);
  const hi = Math.ceil(maxX - 0.25 * width);
  let best = null;
  let runStart = null;
  for (let x = lo; x <= hi + 1; x += 1) {
    const free = x <= hi && rows.filter((r) => rowCrosses(r, x, minGap)).length <= Math.max(COLUMN_MIN_CROSSING_ROWS, COLUMN_MAX_CROSSING_SHARE * rows.length);
    if (free && runStart === null) runStart = x;
    if (!free && runStart !== null) {
      if (x - 1 - runStart >= minGap && (!best || x - 1 - runStart > best.end - best.start)) best = { start: runStart, end: x - 1 };
      runStart = null;
    }
  }
  if (!best) return null;
  const x = (best.start + best.end) / 2;
  const side = { left: { chars: 0, digits: 0, rows: 0, extent: 0 }, right: { chars: 0, digits: 0, rows: 0, extent: 0 } };
  for (const row of rows) {
    if (rowCrosses(row, x, minGap)) continue;
    for (const key of ["left", "right"]) {
      const part = row.items.filter((it) => (it.x + it.w / 2 < x) === (key === "left"));
      if (!part.length) continue;
      side[key].rows += 1;
      side[key].extent += Math.max(...part.map((i) => i.x + i.w)) - Math.min(...part.map((i) => i.x));
      for (const it of part) {
        side[key].chars += it.str.length;
        side[key].digits += (it.str.match(/\d/g) || []).length;
      }
    }
  }
  const total = side.left.chars + side.right.chars;
  if (!total) return null;
  for (const part of Object.values(side)) {
    if (part.rows < COLUMN_MIN_SIDE_ROWS) return null;
    if (part.chars / total < COLUMN_MIN_SIDE_CHAR_SHARE) return null;
    if (part.digits / part.chars > COLUMN_MAX_DIGIT_SHARE) return null;
    if (part.extent / part.rows < COLUMN_MIN_SIDE_WIDTH_SHARE * width) return null;
  }
  return { x, minGap };
}

function readingOrder(rows, gutter) {
  const out = [];
  let left = [];
  let right = [];
  const flush = () => {
    out.push(...clusterRows(left), ...clusterRows(right));
    left = [];
    right = [];
  };
  for (const row of rows) {
    if (rowCrosses(row, gutter.x, gutter.minGap)) {
      flush();
      out.push(row);
    } else {
      for (const it of row.items) (it.x + it.w / 2 < gutter.x ? left : right).push(it);
    }
  }
  flush();
  return out;
}

// x of the gutter between two text columns on one page, or null. Used by the inspector.
export function columnGutter(pageItems) {
  const items = pageItems.filter((i) => i.str && i.str.trim());
  if (!items.length) return null;
  const found = findGutter(clusterRows(items), items);
  return found ? found.x : null;
}

export function groupLines(items) {
  const byPage = new Map();
  const spacesByPage = new Map();
  for (const it of items) {
    if (!it.str) continue;
    if (!it.str.trim()) {
      if (!spacesByPage.has(it.page)) spacesByPage.set(it.page, []);
      spacesByPage.get(it.page).push(it);
      continue;
    }
    if (!byPage.has(it.page)) byPage.set(it.page, []);
    byPage.get(it.page).push(it);
  }
  const lines = [];
  for (const [page, arr] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
    const rows = clusterRows(arr);
    const gutter = findGutter(rows, arr);
    const pageSpaces = spacesByPage.get(page) || [];
    for (const row of gutter ? readingOrder(rows, gutter) : rows) {
      const rowSpaces = pageSpaces.filter((s) => Math.abs(s.y - row.y) <= Math.max(1, (s.h || s.fontSize || 10) * 0.5));
      lines.push({ page, y: row.y, items: row.items, spaces: rowSpaces });
    }
  }
  return lines.map(finishLine);
}
const MARKER_TEXT = /^(?:[ivxlcdm]{1,6}|\d{1,2}|[*\u2020\u2021\u00A7]{1,3})$/i;
const MARKER_MAX_SIZE_RATIO = 0.75; // a footnote marker is clearly smaller than the line ...
const MARKER_MIN_RAISE = 0.2; // ... and sits raised above its baseline, in font sizes

// Footnote markers (a small raised roman numeral, digit or symbol) are not content. They glue onto the
// start of headings and sentences ("xiiiCHAPTER", "iiCard-issuers"), so they are removed from the line.
function withoutFootnoteMarkers(items) {
  const big = items.filter((i) => !MARKER_TEXT.test(i.str.trim()));
  if (!big.length || big.length === items.length) return items;
  const size = median(big.map((i) => i.fontSize));
  const baseline = median(big.map((i) => i.y));
  const kept = items.filter((i) => !(i.fontSize <= MARKER_MAX_SIZE_RATIO * size && i.y - baseline >= MARKER_MIN_RAISE * size && MARKER_TEXT.test(i.str.trim())));
  return kept.length ? kept : items;
}

function finishLine(line) {
  const items = withoutFootnoteMarkers(line.items).sort((a, b) => a.x - b.x);
  const fontSize = Math.max(...items.map((i) => i.fontSize || i.h || 10));
  const cells = [];
  const spans = []; // [left, right] of each cell, used to match row cells to header cells
  let prev = null;
  for (const it of items) {
    const text = it.str.trim();
    const gap = prev ? it.x - (prev.x + prev.w) : 0;
    const last = cells.length - 1;
    const right = it.x + it.w;
    const count = cells.length;
    if (!prev) cells.push(text);
    // Tables often print a currency symbol far to the left of its number, and % or ) far to the right.
    // Keep each symbol with its number so one table column is one cell.
    else if (TRAILING_SYMBOL.test(text) && /\d$/.test(cells[last])) cells[last] += text;
    else if (CURRENCY_SYMBOL.test(text) && gap > 0.15 * fontSize) cells.push(text);
    else if (gap > 1.2 * fontSize) {
      if (CURRENCY_SYMBOL.test(cells[last])) cells[last] += ` ${text}`;
      else cells.push(text);
    } else {
      const prevEnd = prev.x + prev.w;
      const explicitSpace = /\s$/.test(prev.str) || /^\s/.test(it.str)
        || Boolean(line.spaces?.some((s) => s.x >= prevEnd - 1 && s.x + s.w <= it.x + 1));
      cells[last] += (gap > 0.15 * fontSize || explicitSpace ? " " : "") + text;
    }
    if (cells.length > count) spans.push([it.x, right]);
    else spans[last][1] = Math.max(spans[last][1], right);
    prev = it;
  }
  const bbox = [
    Math.min(...items.map((i) => i.x)),
    Math.min(...items.map((i) => i.y)),
    Math.max(...items.map((i) => i.x + i.w)),
    Math.max(...items.map((i) => i.y + (i.h || fontSize))),
  ];
  const fonts = new Set(items.map((i) => i.font));
  const font = fonts.size === 1 ? [...fonts][0] : undefined;
  return { page: line.page, y: line.y, fontSize, cells, spans, text: cells.join("  "), bbox, ...(font ? { font } : {}) };
}

export function classifyLines(lines) {
  const sized = lines.filter((l) => l.text.length > 40).map((l) => l.fontSize);
  const body = median(sized.length ? sized : lines.map((l) => l.fontSize));
  const { bodyFont, signalOn: fontSignal } = fontProfile(lines);
  const headingShape = (l) => l.cells.length <= 2 && l.text.length <= HEADING_MAX_CHARS;
  // A whole line in another font can still be a wrapped piece of a paragraph. It is not a heading when it
  // ends like a sentence, when the next line carries on in lowercase (and this one has several words),
  // or when it starts in lowercase right after a line that did not finish.
  const words = (l) => l.text.split(/\s+/).filter(Boolean).length;
  const startsLower = (l) => /^\p{Ll}/u.test(l.text.trim());
  // Number of consecutive lines around index that share this line's page, font and size at paragraph spacing.
  const styleRun = (index) => {
    const same = (a, b) => a && b && a.page === b.page && a.font === b.font && Math.abs(a.fontSize - b.fontSize) <= 0.5 && Math.abs(a.y - b.y) <= FRAGMENT_RUN_MAX_LEADING * a.fontSize;
    let run = 1;
    for (let i = index - 1; i >= 0 && same(lines[i], lines[i + 1]); i -= 1) run += 1;
    for (let i = index + 1; i < lines.length && same(lines[i - 1], lines[i]); i += 1) run += 1;
    return run;
  };
  const isFragment = (l, previous, next, index) => {
    const continues = next && next.page === l.page && startsLower(next) && words(l) >= FRAGMENT_MIN_WORDS && styleRun(index) >= FRAGMENT_MIN_RUN;
    const follows = previous && previous.page === l.page && startsLower(l) && !/[.!?:;)"\u201D]$/.test(previous.text.trim());
    return Boolean(continues || follows);
  };
  const isFontHeading = (l, previous, next, index) => fontSignal && headingShape(l) && l.font && l.font !== bodyFont
    && l.fontSize >= body * FONT_MIN_SIZE_RATIO && /\p{L}/u.test(l.text) && !/[.,;]$/.test(l.text.trim())
    && (!BARE_NUMBER_START.test(l.text) || numberedTitle(l.text.trim()))
    && !isFragment(l, previous, next, index);
  // A single-level numbered title ("6. GENERAL EXCLUSIONS:", "7. Conditions Applicable to Part Two"): a title-like
  // line that ends with a colon, has an all-caps label before a colon, or has several words. Short numbered list
  // items ("2. Nebulization"), sentences and lines ending in a full stop are not headings.
  // A title that starts with a number: ends with a colon, has an all-caps label before a colon, is all caps, or has
  // several title-case words. Short list items ("2. Nebulization", "5 Revision of skin plasty") are not titles.
  const numberedTitle = (text) => {
    const rest = text.replace(NUMBER_PREFIX, "");
    const colon = rest.indexOf(":");
    const capsLabel = colon > 0 && !/\p{Ll}/u.test(rest.slice(0, colon));
    const allCaps = rest.replace(/[^\p{L}]/gu, "").length >= NUMBERED_CAPS_MIN_LETTERS && !/\p{Ll}/u.test(rest);
    return titleLike(text) && (text.endsWith(":") || capsLabel || allCaps || rest.split(/\s+/).filter(Boolean).length >= SINGLE_NUMBER_MIN_WORDS);
  };
  const isSingleNumberHeading = (l) => {
    const text = l.text.trim();
    if (l.cells.length > 2 || text.length > SINGLE_NUMBER_MAX_CHARS || !SINGLE_NUMBER_TITLE.test(text)) return false;
    if (/[.,;!?]$/.test(text) || !titleLike(text)) return false;
    const rest = text.replace(NUMBER_PREFIX, "");
    if (rest.split(/\s+/).filter((w) => /\d/.test(w)).length >= SINGLE_NUMBER_MAX_DIGIT_WORDS) return false; // a table row, not a title
    return numberedTitle(text);
  };
  // A numbered run-in clause ("3.1 LABEL: text ...") is capped by the length of its label, not of the whole line.
  const isNumberHeading = (l) => {
    if (l.cells.length > 2 || !DOTTED_NUMBER_CAPITAL.test(l.text) || !titleLike(l.text)) return false;
    const label = runInLabelEnd(l.text);
    return label >= 0 ? label <= HEADING_MAX_CHARS : l.text.length <= HEADING_MAX_CHARS && !/[.,;:!?]$/.test(l.text.trim());
  };
  const kinds = lines.map((l, index) => {
    const { years, values: nonYearNumeric } = cellCounts(l.cells);
    const hasFollowingRows = isTableRow(lines[index + 1])
      && isTableRow(lines[index + 2])
      && Math.abs(lines[index + 1].cells.length - l.cells.length) <= 1
      && Math.abs(lines[index + 2].cells.length - l.cells.length) <= 1;
    let kind = "text";
    let headingBy = null;
    if ((l.cells.length >= 2 && years >= 2 && nonYearNumeric === 0)
      || (l.cells.length >= 3 && nonYearNumeric === 0 && hasFollowingRows)) kind = "table_header";
    else if (l.cells.length >= 3 && nonYearNumeric >= 2) kind = "table_row";
    else if (body && l.fontSize >= body * 1.15 && l.text.length <= 120 && l.cells.length <= 2) { kind = "heading"; headingBy = "size"; }
    else if (isFontHeading(l, lines[index - 1], lines[index + 1], index)) { kind = "heading"; headingBy = "font"; }
    else if (isNumberHeading(l) || isSingleNumberHeading(l)) { kind = "heading"; headingBy = "number"; }
    return { ...l, kind, ...(headingBy ? { headingBy } : {}) };
  });
  // A page where many two-cell lines would be font headings holds table-header fragments, not headings.
  // Single-cell lines are never demoted: dense pages of real headings exist (notes, item lists).
  // Numbered clauses are structure, so numbering headings are never demoted here.
  const pageLines = new Map();
  const pageSoft = new Map();
  for (const l of kinds) {
    pageLines.set(l.page, (pageLines.get(l.page) || 0) + 1);
    if (l.kind === "heading" && l.headingBy === "font" && l.cells.length > 1) pageSoft.set(l.page, (pageSoft.get(l.page) || 0) + 1);
  }
  const demoted = kinds.map((l) => {
    const soft = pageSoft.get(l.page) || 0;
    if (l.kind === "heading" && l.headingBy === "font" && l.cells.length > 1 && soft >= CROWDED_PAGE_MIN_HEADINGS && soft / pageLines.get(l.page) > CROWDED_PAGE_MAX_SHARE) {
      const { headingBy, ...rest } = l;
      return { ...rest, kind: "text" };
    }
    return l;
  });
  // A heading that wraps: the next line has the same style, follows at single-line spacing, and is either
  // lowercase (a plain continuation) or all caps like the first line. It continues the heading.
  const upper = (t) => /\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t);
  for (let i = 0; i + 1 < demoted.length; i += 1) {
    const a = demoted[i];
    const b = demoted[i + 1];
    if (a.kind !== "heading" || a.page !== b.page || b.kind === "table_header" || b.kind === "table_row") continue;
    const gap = a.y - b.y;
    if (!(gap > 0 && gap <= HEADING_WRAP_MAX_LEADING * a.fontSize)) continue;
    if (Math.abs(a.fontSize - b.fontSize) > 0.5 || a.font !== b.font) continue;
    const next = b.text.trim();
    if (NUMBER_PREFIX.test(next) && /^\d/.test(next)) continue;
    if (/[.:;]$/.test(a.text.trim())) continue;
    if (/^\p{Ll}/u.test(next) || (upper(a.text) && upper(next))
      || (b.kind === "heading" && !upper(a.text) && !upper(b.text) && /^\p{Lu}/u.test(next) && !NUMBER_PREFIX.test(next))) {
      demoted[i + 1] = { ...b, kind: "heading", headingBy: a.headingBy || b.headingBy || "font", continues: true };
    }
  }
  return demoted;
}

// ---- Running headers/footers -------------------------------------------------------------------
// A line is a running header/footer when the same text (digits ignored) is the first or last line of
// many pages. Only repetition and position are used, never words.
// Position is "which edge, and how many lines in from it", not an absolute height: pages printed from
// web content put the footer right after the text, so its height changes from page to page.
// Thresholds: only the first/last 3 lines of a page are candidates; the text must repeat on the same
// edge on at least 3 pages AND on at least 30% of the document's pages (so a line that repeats twice,
// or a stray repeat in a long document, is kept); and its distance from the edge may differ by at
// most 1 line from the typical distance (so a line that is first on some pages and third on others
// is not treated as a header).
const RUNNING_EDGE_LINES = 3;
const RUNNING_MIN_PAGES = 3;
const RUNNING_MIN_SHARE = 0.3;
const RUNNING_RANK_TOLERANCE = 1;

export function normalizeRunningText(text) {
  return String(text).toLowerCase().replace(/\s+/g, " ").trim().replace(/\d+/g, "#");
}

// lines: classified lines (kind set). Returns { remove: Set<index>, patterns: [{ pattern, side, pages, lines }] }.
export function findRunningLines(lines) {
  const byPage = new Map();
  lines.forEach((l, i) => {
    if (!byPage.has(l.page)) byPage.set(l.page, []);
    byPage.get(l.page).push(i);
  });
  const needed = Math.max(RUNNING_MIN_PAGES, Math.ceil(byPage.size * RUNNING_MIN_SHARE));
  const groups = new Map();
  for (const idxs of byPage.values()) {
    idxs.forEach((i, pos) => {
      const fromTop = pos;
      const fromBottom = idxs.length - 1 - pos;
      if (Math.min(fromTop, fromBottom) >= RUNNING_EDGE_LINES) return;
      const l = lines[i];
      if (l.kind === "heading" || l.kind === "table_row" || l.kind === "table_header") return;
      const key = normalizeRunningText(l.text);
      if (!key) return;
      const side = fromTop <= fromBottom ? "top" : "bottom";
      const groupKey = `${side}|${key}`;
      if (!groups.has(groupKey)) groups.set(groupKey, { pattern: key, side, hits: [] });
      groups.get(groupKey).hits.push({ i, rank: side === "top" ? fromTop : fromBottom });
    });
  }
  const remove = new Set();
  const patterns = [];
  for (const { pattern, side, hits } of groups.values()) {
    const typicalRank = median(hits.map((h) => h.rank));
    const same = hits.filter((h) => Math.abs(h.rank - typicalRank) <= RUNNING_RANK_TOLERANCE);
    const pages = new Set(same.map((h) => lines[h.i].page));
    if (pages.size < needed) continue;
    same.forEach((h) => remove.add(h.i));
    patterns.push({ pattern, side, pages: pages.size, lines: same.length });
  }
  patterns.sort((x, y) => y.pages - x.pages || x.pattern.localeCompare(y.pattern));
  return { remove, patterns };
}

// Drops running lines from grouped lines. Returns { lines, removed, patterns }.
export function stripRunningLines(lines) {
  const { remove, patterns } = findRunningLines(classifyLines(lines));
  return { lines: remove.size ? lines.filter((_, i) => !remove.has(i)) : lines, removed: remove.size, patterns };
}

// Heading style = size (to half a point) plus font id. Styles are ranked from large to small size; a
// document where some heading style spans several pages ignores styles found on one page only (a cover or a stray large line).
// Returns Map<styleKey, rank>; headings whose style is absent do not take part in the section path.
const styleKey = (l) => `${Math.round(l.fontSize * 2) / 2}|${l.font || ""}`;
function headingRanks(classified) {
  const styles = new Map();
  for (const l of classified) {
    if (l.kind !== "heading") continue;
    const key = styleKey(l);
    if (!styles.has(key)) styles.set(key, { size: l.fontSize, first: styles.size, pages: new Set() });
    styles.get(key).pages.add(l.page);
  }
  const spans = (st) => st.pages.size >= HEADING_STYLE_MIN_PAGES;
  const recurring = [...styles.values()].some(spans);
  const usable = [...styles.entries()].filter(([, st]) => !recurring || spans(st));
  usable.sort(([, a], [, b]) => b.size - a.size || a.first - b.first);
  return new Map(usable.map(([key], rank) => [key, rank]));
}

// Multi-line table header reconstruction: scan upward from the first table_row for header lines
// whose horizontal cell spans overlap the table's columns, skipping brief single-cell sub-labels.
const HEADER_SCAN_LINES = 8;
const HEADER_MAX_LINES = 5;
const HEADER_MAX_SUBLABELS = 2;
const HEADER_OVERLAP_TOL = 4;

const isProse = (l) => l.kind === "text" && l.cells.length === 1 && !/:$/.test(l.text.trim())
  && (l.text.split(/\s+/).filter(Boolean).length >= 6 || /[.!?]$/.test(l.text.trim()));

function collectHeaderLines(classified, rowIndex) {
  const row = classified[rowIndex];
  if (!row || !row.spans) return [];
  const valMinX = row.spans[1]?.[0] ?? row.spans[0][0];
  const collected = [];
  let sublabels = 0;
  for (let i = rowIndex - 1; i >= 0 && rowIndex - i <= HEADER_SCAN_LINES && collected.length < HEADER_MAX_LINES; i -= 1) {
    const l = classified[i];
    if (l.page !== row.page || l.kind === "table_row" || isProse(l)) break;
    if (l.cells.length === 1) {
      if (collected.length > 0 || sublabels >= HEADER_MAX_SUBLABELS) break;
      sublabels += 1;
      continue;
    }
    if (cellCounts(l.cells).values > 0 || !l.spans) break;
    const overlapsTable = l.spans.some(([, right]) => right >= valMinX - HEADER_OVERLAP_TOL);
    if (!overlapsTable) break;
    collected.unshift(l);
  }
  return collected;
}

function mergeHeaderLines(headerLines, row) {
  const n = row.cells.length;
  if (!headerLines.length || !row.spans) return [];
  const cols = Array.from({ length: n }, () => []);
  const valStart = row.spans[1]?.[0] ?? row.spans[0][0];
  const overlap = ([a, b], [c, d]) => Math.min(b, d) - Math.max(a, c);
  for (const hl of headerLines) {
    if (!hl.spans) continue;
    for (let j = 0; j < hl.cells.length; j += 1) {
      const span = hl.spans[j];
      const text = hl.cells[j].trim();
      if (!text) continue;
      const direct = [];
      for (let i = 0; i < n; i += 1) {
        if (overlap(span, row.spans[i]) >= -HEADER_OVERLAP_TOL) direct.push(i);
      }
      if (direct.length > 0) {
        for (const i of direct) cols[i].push(text);
        continue;
      }
      const leftBound = j > 0 ? (hl.spans[j - 1][1] + span[0]) / 2 : -Infinity;
      const rightBound = j + 1 < hl.spans.length ? (span[1] + hl.spans[j + 1][0]) / 2 : Infinity;
      const inBand = [];
      for (let i = 0; i < n; i += 1) {
        if (i === 0 && span[0] > valStart - HEADER_OVERLAP_TOL) continue;
        const center = (row.spans[i][0] + row.spans[i][1]) / 2;
        if (center >= leftBound && center <= rightBound) inBand.push(i);
      }
      if (inBand.length > 0) {
        for (const i of inBand) cols[i].push(text);
      }
    }
  }
  const merged = cols.map((parts) => parts.join(" ").replace(/\s+/g, " ").trim());
  return merged.some(Boolean) ? merged : [];
}

// Header name for every cell of a table row. Columns are matched by order when the counts show that nothing
// is blank: one heading per cell including the label column, or every heading but the label's. Otherwise
// they are matched by position (equal counts can hide a blank value when the label column has no heading):
// each value takes the header nearest to it. If two values claim one header, fall back to right alignment.
function alignHeader(header, row) {
  if (!header) return [];
  const n = row.cells.length;
  const shift = n - header.cells.length;
  const byOrder = Array.from({ length: n }, (_, i) => header.cells[i - shift] || "");
  if (!header.spans || !row.spans || shift === 1) return byOrder;
  const labelHeaded = header.spans[0][0] < row.spans[0][1]; // the first heading sits over the label column
  if (shift === 0 && labelHeaded) return byOrder;
  const distance = ([a, b], [c, d]) => Math.min(Math.abs(a - c), Math.abs(b - d), Math.abs(a + b - c - d) / 2);
  const out = new Array(n).fill("");
  const used = new Set();
  for (let i = 1; i < n; i += 1) {
    let best = 0;
    for (let j = 1; j < header.spans.length; j += 1) {
      if (distance(row.spans[i], header.spans[j]) < distance(row.spans[i], header.spans[best])) best = j;
    }
    if (used.has(best)) return byOrder;
    used.add(best);
    out[i] = header.cells[best];
  }
  if (!used.has(0)) out[0] = header.cells[0];
  return out;
}

export function buildChunks({ docId, docTitle, lines, maxChars = 900 }) {
  const chunks = [];
  const stack = [];
  let header = null;
  let buf = [];
  let bufLen = 0;
  let n = 0;
  const section = () => stack.map((h) => h.text).join(" > ");
  const emit = (type, text, body, ls, table) => {
    n += 1;
    const sec = section();
    const ctx = [docTitle, sec].filter(Boolean).join(" > ");
    chunks.push({
      id: `${docId}:${n}`,
      docId,
      type,
      text,
      indexText: `[${ctx}] ${body}`,
      page: ls[0].page,
      section: sec,
      lines: ls.map((l) => ({ text: l.text, page: l.page, bbox: l.bbox, fontSize: l.fontSize })),
      ...(table ? { table } : {}),
    });
  };
  const flush = () => {
    if (!buf.length) return;
    const text = buf.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim();
    if (text) emit("text", text, text, buf);
    buf = [];
    bufLen = 0;
  };

  // Remove running headers/footers first, then classify the clean sequence (so a footer between two
  // table rows can't break header detection). A page change always ends the current paragraph, so
  // every chunk lies on exactly one page and its page label is correct.
  let prevPage = null;
  const classified = classifyLines(stripRunningLines(lines).lines);
  const ranks = headingRanks(classified);
  let lastHeading = null;
  for (let idx = 0; idx < classified.length; idx += 1) {
    const l = classified[idx];
    if (prevPage !== null && l.page !== prevPage) flush();
    prevPage = l.page;
    if (l.kind === "heading" && l.continues) {
      if (lastHeading) lastHeading.text = `${lastHeading.text} ${l.text.replace(/\s+/g, " ").trim()}`;
      if (l.headingBy !== "size") { buf.push(l); bufLen += l.text.length + 1; }
      continue;
    }
    lastHeading = null;
    if (l.kind === "heading") {
      flush();
      const rank = ranks.get(styleKey(l));
      if (rank !== undefined) {
        const level = rank * 10 + numberDepth(l.text);
        while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
        lastHeading = { level, text: headingLabel(l) };
        stack.push(lastHeading);
      }
      if (l.headingBy === "size") header = null;
      if (l.headingBy !== "size") { buf.push(l); bufLen += l.text.length + 1; } // keep the words searchable
    } else if (l.kind === "table_header") {
      flush();
      header = l;
    } else if (l.kind === "table_row") {
      flush();
      const localHeaderLines = collectHeaderLines(classified, idx);
      const merged = mergeHeaderLines(localHeaderLines, l);
      const alignedHeader = merged.length ? merged : alignHeader(header, l);
      if (merged.length) header = { cells: merged, spans: l.spans };
      const pairs = l.cells.slice(1).map((c, j) => {
        const i = j + 1;
        const name = alignedHeader[i] || `col${i}`;
        return `${name}: ${c}`;
      });
      emit(
        "table_row",
        l.cells.join(" | "),
        `Table row. ${l.cells[0]}; ${pairs.join("; ")}`,
        [l],
        { header: alignedHeader, cells: [...l.cells] },
      );
    } else {
      if (isProse(l)) header = null;
      buf.push(l);
      bufLen += l.text.length + 1;
      if ((bufLen >= maxChars && /[.!?:;"\u201D)]$/.test(l.text.trim())) || bufLen >= maxChars * 1.5) flush();
    }
  }
  flush();
  return chunks;
}