import { BM25 } from "./core/bm25.js";
import { rrf } from "./core/fusion.js";
import { tokenize } from "./core/text.js";
import { RETRIEVAL } from "./config.js";

export class Index {
  constructor() {
    this.chunks = new Map();
    this.vectors = new Map();
    this.bm25 = new BM25();
  }

  add(chunk, vector) {
    this.chunks.set(chunk.id, chunk);
    this.vectors.set(chunk.id, vector);
    this.bm25.add(chunk.id, tokenize(chunk.indexText));
  }

  dense(qvec, k) {
    const scored = [];
    for (const [id, v] of this.vectors) {
      let s = 0;
      for (let i = 0; i < v.length; i++) s += v[i] * qvec[i]; // vectors are L2-normalized
      scored.push([id, s]);
    }
    return scored.sort((a, b) => b[1] - a[1]).slice(0, k).map(([id]) => id);
  }

  // Dense + BM25 -> RRF -> cross-encoder rerank. Returns per-stage ranks for the "why this passage" view.
  async search(query, { embedQuery, rerank }) {
    const qvec = await embedQuery(query);
    const denseIds = this.dense(qvec, RETRIEVAL.candidates);
    const sparseIds = this.bm25.search(tokenize(query), RETRIEVAL.candidates).map((r) => r.id);
    const fused = rrf([denseIds, sparseIds]).slice(0, RETRIEVAL.candidates);
    if (fused.length === 0) return { abstain: true, results: [] };
    const scores = await rerank(query, fused.map((f) => this.chunks.get(f.id).indexText));
    const results = fused
      .map((f, i) => ({
        chunk: this.chunks.get(f.id),
        score: scores[i],
        ranks: { dense: denseIds.indexOf(f.id) + 1 || null, sparse: sparseIds.indexOf(f.id) + 1 || null, fused: i + 1 },
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, RETRIEVAL.top);
    return { abstain: results[0].score < RETRIEVAL.minRerankScore, results };
  }
}
