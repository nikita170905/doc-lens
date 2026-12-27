import { RETRIEVAL } from "./config.js";
import { assessClaim } from "./core/verify.js";
import { locateQuote } from "./core/anchors.js";
import * as api from "./api.js";

export function buildContexts(results) {
  const contexts = [];
  let total = 0;
  for (const r of results) {
    const body = r.chunk.type === "table_row" && r.chunk.table?.header?.length
      ? `${r.chunk.table.header.join(" | ")}\n${r.chunk.text}`
      : r.chunk.text;
    const text = body.slice(0, RETRIEVAL.maxContextChars);
    if (total + text.length > RETRIEVAL.maxTotalContextChars) break;
    total += text.length;
    contexts.push({ id: `c${contexts.length + 1}`, text, page: r.chunk.page, chunk: r.chunk });
  }
  return contexts;
}

export function locateInCitedChunks(citedChunks, quote) {
  let approx = null;
  for (const chunk of citedChunks) {
    const located = locateQuote(chunk.lines, quote);
    if (located.exact) return { chunk, highlight: located.lines, exact: true };
    if (!approx && located.lines.length) approx = { chunk, highlight: located.lines, exact: false };
  }
  if (approx) return approx;
  const primary = citedChunks[0];
  return { chunk: primary, highlight: primary.lines, exact: false };
}

export async function answer(question, index, models, getChallengeToken) {
  const found = await index.search(question, models);
  if (found.abstain) return { abstain: true, reason: "The closest passages don't look relevant enough to answer from.", claims: [], found: found.results };
  const contexts = buildContexts(found.results);
  const res = await api.ask(question, contexts.map(({ id, text, page }) => ({ id, text, page })), getChallengeToken);
  const byId = new Map(contexts.map((c) => [c.id, c]));
  const claims = res.claims.map((c) => {
    const cited = c.chunkIds.map((id) => byId.get(id));
    const tables = cited.map((x) => x.chunk.table).filter(Boolean);
    const check = assessClaim(c, cited.map((x) => x.text), tables);
    const located = locateInCitedChunks(cited.map((x) => x.chunk), c.quote);
    return { ...c, ...check, chunk: located.chunk, highlight: located.highlight, exact: located.exact };
  });
  return { abstain: res.abstain, reason: res.reason, claims, found: found.results };
}
