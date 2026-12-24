import { normalizeForMatch } from "../public/js/core/text.js";
import { recallAtK } from "./metrics.js";

// Primary evidence remains backward-compatible with the original schema.
// valid_pages contains only additional, independently verified physical PDF pages.
export function goldEvidence(item) {
  const gold = item?.gold ?? {};
  const evidence = [];
  if (Number.isInteger(gold.page) && typeof gold.quote === "string" && gold.quote !== "TO_FILL") {
    evidence.push({ page: gold.page, quote: gold.quote, primary: true });
  }
  if (Array.isArray(gold.valid_pages)) {
    for (const entry of gold.valid_pages) {
      if (
        Number.isInteger(entry?.page)
        && typeof entry?.quote === "string"
        && entry.quote.length > 0
        && entry.quote !== "TO_FILL"
      ) {
        evidence.push({ page: entry.page, quote: entry.quote, primary: false });
      }
    }
  }
  return evidence;
}

export function checkHit(chunk, item) {
  const chunkDoc = chunk?.doc ?? chunk?.docId;
  const docOk = Boolean(chunkDoc && item?.doc && chunkDoc === item.doc);
  const evidence = goldEvidence(item);
  const pageEvidence = evidence.filter((entry) => entry.page === chunk?.page);
  const pageOk = pageEvidence.length > 0;
  const norm = (s) => normalizeForMatch(String(s ?? "").replace(/\|/g, " "));
  const chunkText = norm(chunk?.text);
  const matchedEvidence = pageEvidence.find((entry) => (
    norm(entry.quote).length > 0
    && chunkText.includes(norm(entry.quote))
  ));
  const quoteOk = Boolean(matchedEvidence);
  return {
    docOk,
    pageOk,
    quoteOk,
    hit: docOk && pageOk && quoteOk,
    matchedPage: matchedEvidence?.page ?? null,
  };
}

export function relevantChunkIds(item, chunks) {
  return chunks.filter((chunk) => checkHit(chunk, item).hit).map((chunk) => chunk.id);
}

export function recallForItem(rankedIds, relevantIds, k) {
  return relevantIds.length ? recallAtK(rankedIds, relevantIds, k) : 0;
}

export function unreachableAnswerableItemIds(records, chunks) {
  return records
    .filter(({ item }) => item.answerable && relevantChunkIds(item, chunks).length === 0)
    .map(({ item }) => item.id);
}

export function formatMarkdownTable(rows) {
  const header = "| Config | Recall@1 | Recall@3 | Recall@5 | MRR | nDCG@5 |";
  const rule = "|---|---:|---:|---:|---:|---:|";
  const body = rows.map((r) => `| ${r.config} | ${r.recallAt1} | ${r.recallAt3} | ${r.recallAt5} | ${r.mrr} | ${r.ndcgAt5} |`);
  return [header, rule, ...body].join("\n");
}
