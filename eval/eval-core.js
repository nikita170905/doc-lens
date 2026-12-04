import { normalizeForMatch } from "../public/js/core/text.js";
import { recallAtK } from "./metrics.js";

export function checkHit(chunk, item) {
  const chunkDoc = chunk?.doc ?? chunk?.docId;
  const quote = normalizeForMatch(item?.gold?.quote ?? "");
  const docOk = Boolean(chunkDoc && item?.doc && chunkDoc === item.doc);
  const pageOk = Boolean(chunk && item?.gold && chunk.page === item.gold.page);
  const quoteOk = Boolean(chunk && quote.length > 0 && normalizeForMatch(chunk.text ?? "").includes(quote));
  return { docOk, pageOk, quoteOk, hit: docOk && pageOk && quoteOk };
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
