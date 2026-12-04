// Pure layout logic: PDF text items -> lines -> classified lines -> structure-aware chunks.
// pdf.js specifics live in ingest.js; everything here is testable without a PDF.

const NUMERIC_CELL = /^\(?\$?\s?\d[\d,]*(\.\d+)?\)?%?$/;
const YEAR_CELL = /^(19|20)\d{2}$/;
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

// items: [{ str, x, y, w, h, fontSize, page }] in PDF user space (y grows upward).
export function groupLines(items) {
  const byPage = new Map();
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    if (!byPage.has(it.page)) byPage.set(it.page, []);
    byPage.get(it.page).push(it);
  }
  const lines = [];
  for (const [page, arr] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
    arr.sort((a, b) => b.y - a.y);
    let cur = null;
    for (const it of arr) {
      const tol = Math.max(1, (it.h || it.fontSize || 10) * 0.5);
      if (cur && Math.abs(cur.y - it.y) <= tol) cur.items.push(it);
      else {
        cur = { page, y: it.y, items: [it] };
        lines.push(cur);
      }
    }
  }
  return lines.map(finishLine);
}

function finishLine(line) {
  const items = line.items.sort((a, b) => a.x - b.x);
  const fontSize = Math.max(...items.map((i) => i.fontSize || i.h || 10));
  const cells = [];
  let prev = null;
  for (const it of items) {
    const gap = prev ? it.x - (prev.x + prev.w) : 0;
    if (!prev || gap > 1.2 * fontSize) cells.push(it.str.trim());
    else cells[cells.length - 1] += (gap > 0.15 * fontSize ? " " : "") + it.str.trim();
    prev = it;
  }
  const bbox = [
    Math.min(...items.map((i) => i.x)),
    Math.min(...items.map((i) => i.y)),
    Math.max(...items.map((i) => i.x + i.w)),
    Math.max(...items.map((i) => i.y + (i.h || fontSize))),
  ];
  return { page: line.page, y: line.y, fontSize, cells, text: cells.join("  "), bbox };
}

export function classifyLines(lines) {
  const sized = lines.filter((l) => l.text.length > 40).map((l) => l.fontSize);
  const body = median(sized.length ? sized : lines.map((l) => l.fontSize));
  const isTableRow = (line) => {
    if (!line) return false;
    const numeric = line.cells.filter((c) => NUMERIC_CELL.test(c.replace(/\s/g, ""))).length;
    const years = line.cells.filter((c) => YEAR_CELL.test(c)).length;
    return line.cells.length >= 3 && numeric - years >= 2;
  };
  return lines.map((l, index) => {
    const numeric = l.cells.filter((c) => NUMERIC_CELL.test(c.replace(/\s/g, ""))).length;
    const years = l.cells.filter((c) => YEAR_CELL.test(c)).length;
    const nonYearNumeric = numeric - years;
    const hasFollowingRows = isTableRow(lines[index + 1])
      && isTableRow(lines[index + 2])
      && Math.abs(lines[index + 1].cells.length - l.cells.length) <= 1
      && Math.abs(lines[index + 2].cells.length - l.cells.length) <= 1;
    let kind = "text";
    if ((l.cells.length >= 2 && years >= 2 && nonYearNumeric === 0)
      || (l.cells.length >= 3 && nonYearNumeric === 0 && hasFollowingRows)) kind = "table_header";
    else if (l.cells.length >= 3 && nonYearNumeric >= 2) kind = "table_row";
    else if (body && l.fontSize >= body * 1.15 && l.text.length <= 120 && l.cells.length <= 2) kind = "heading";
    return { ...l, kind };
  });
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

  for (const l of classifyLines(lines)) {
    if (l.kind === "heading") {
      flush();
      while (stack.length && stack[stack.length - 1].size <= l.fontSize) stack.pop();
      stack.push({ size: l.fontSize, text: l.text.trim() });
      header = null;
    } else if (l.kind === "table_header") {
      flush();
      header = l.cells;
    } else if (l.kind === "table_row") {
      flush();
      const shift = header ? l.cells.length - header.length : 0;
      const alignedHeader = header
        ? Array.from({ length: l.cells.length }, (_, i) => header[i - shift] || "")
        : [];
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
      buf.push(l);
      bufLen += l.text.length + 1;
      if ((bufLen >= maxChars && /[.!?:;"\u201D)]$/.test(l.text.trim())) || bufLen >= maxChars * 1.5) flush();
    }
  }
  flush();
  return chunks;
}
