import { extractNumbers, numbersMatch } from "./numeric.js";
import { normalizeForMatch } from "./text.js";

export function isPeriodLikeHeading(heading) {
  const text = normalizeForMatch(heading);
  return /^(?:(?:19|20)\d{2}|q[1-4](?:\s*(?:19|20)\d{2})?|fy\s?(?:\d{2}|\d{4})|fiscal year\s+(?:\d{2}|\d{4}))$/.test(text);
}

function isLetterOrNumber(character) {
  return /[\p{L}\p{N}]/u.test(character);
}

export function findHeadingMentions(claimText, headingText) {
  const text = normalizeForMatch(claimText);
  const heading = normalizeForMatch(headingText);
  if (!heading) return [];

  const found = [];
  let searchFrom = 0;
  let start;
  while ((start = text.indexOf(heading, searchFrom)) !== -1) {
    const end = start + heading.length;
    const before = Array.from(text.slice(0, start)).pop() || "";
    const after = Array.from(text.slice(end))[0] || "";
    if (!isLetterOrNumber(before) && !isLetterOrNumber(after)) {
      found.push({ start, end, text: text.slice(start, end) });
    }
    searchFrom = end;
  }
  return found;
}

function hasUnmatchedQuarterLabel(claimText) {
  const normalized = normalizeForMatch(claimText);
  return [...normalized.matchAll(/q\d+(?:\s+(?:19|20)\d{2})?/gi)]
    .some(([label]) => findHeadingMentions(claimText, label).length > 0);
}

function distance(position, mention) {
  if (position < mention.start) return mention.start - position;
  if (position > mention.end) return position - mention.end;
  return 0;
}

export function checkTableClaim(claimText, table) {
  const rawHeaders = table?.header || [];
  const cells = table?.cells || [];
  if (rawHeaders.length === 0 || cells.length <= 2) return { status: "ok", detail: "" };
  const shift = cells.length - rawHeaders.length;
  const headers = Array.from({ length: cells.length }, (_, index) => rawHeaders[index - shift] || "");

  const claim = normalizeForMatch(claimText);
  const headings = headers.slice(1).map((text, index) => ({
    text,
    column: index + 1,
  }));
  const mentions = headings.flatMap((heading) =>
    findHeadingMentions(claimText, heading.text)
      .map((mention) => ({ ...mention, column: heading.column })));
  const claimNumbers = extractNumbers(claimText);
  let searchFrom = 0;
  const positionedNumbers = claimNumbers.map((number) => {
    const start = claimText.indexOf(number.raw, searchFrom);
    const end = start + number.raw.length;
    searchFrom = end;
    return {
      number,
      start: normalizeForMatch(claimText.slice(0, start)).length,
      end: normalizeForMatch(claimText.slice(0, end)).length,
    };
  });
  const rowNumbers = cells.slice(1).map((cell, index) => ({
    column: index + 1,
    numbers: extractNumbers(cell),
  }));
  const matchingValues = positionedNumbers.filter(({ number, start, end }) => {
    const isHeadingNumber = mentions.some((mention) => start >= mention.start && end <= mention.end);
    return !isHeadingNumber && rowNumbers.some(({ numbers }) => numbers.some((value) => numbersMatch(number, value)));
  });

  if (mentions.length === 0
    && rowNumbers.length >= 2
    && headings.length === rowNumbers.length
    && headings.every((heading) => isPeriodLikeHeading(heading.text))
    && !hasUnmatchedQuarterLabel(claimText)
    && matchingValues.length > 0) {
    return { status: "no_column", detail: headings.map((heading) => heading.text).join(", ") };
  }

  for (const { number, start } of matchingValues) {
    const sourceColumns = rowNumbers
      .filter(({ numbers }) => numbers.some((value) => numbersMatch(number, value)))
      .map(({ column }) => column);
    const sourceMentions = mentions.filter((mention) => sourceColumns.includes(mention.column));
    const otherMentions = mentions.filter((mention) => !sourceColumns.includes(mention.column));
    if (!otherMentions.length) continue;
    const nearestSource = sourceMentions.reduce((nearest, mention) =>
      Math.min(nearest, distance(start, mention)), Infinity);
    const nearestOther = otherMentions.reduce((nearest, mention) =>
      Math.min(nearest, distance(start, mention)), Infinity);
    if (nearestOther < nearestSource) {
      const sourceMention = sourceMentions.length
        ? sourceMentions.reduce((nearest, mention) =>
          distance(start, mention) < distance(start, nearest) ? mention : nearest)
        : { column: sourceColumns[0] };
      const otherMention = otherMentions.reduce((nearest, mention) =>
        distance(start, mention) < distance(start, nearest) ? mention : nearest);
      return {
        status: "wrong_column",
        detail: `In the source, ${number.raw} is under ${headers[sourceMention.column]}, not ${headers[otherMention.column]}.`,
      };
    }
  }
  return { status: "ok", detail: "" };
}
