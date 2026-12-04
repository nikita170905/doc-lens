// Okapi BM25 over pre-tokenized documents. In-memory; the corpus lives in the visitor's tab.
export class BM25 {
  constructor({ k1 = 1.2, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.ids = [];
    this.len = [];
    this.total = 0;
    this.postings = new Map();
  }

  add(id, tokens) {
    const index = this.ids.length;
    this.ids.push(id);
    this.len.push(tokens.length);
    this.total += tokens.length;
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    for (const [term, n] of tf) {
      let list = this.postings.get(term);
      if (!list) this.postings.set(term, (list = []));
      list.push([index, n]);
    }
  }

  search(queryTokens, k = 20, filter = null) {
    const N = this.ids.length;
    if (N === 0) return [];
    const avg = this.total / N || 1;
    const scores = new Map();
    for (const term of new Set(queryTokens)) {
      const posts = this.postings.get(term);
      if (!posts) continue;
      const idf = Math.log(1 + (N - posts.length + 0.5) / (posts.length + 0.5));
      for (const [i, tf] of posts) {
        if (filter && !filter(this.ids[i])) continue;
        const denom = tf + this.k1 * (1 - this.b + (this.b * this.len[i]) / avg);
        scores.set(i, (scores.get(i) || 0) + (idf * tf * (this.k1 + 1)) / denom);
      }
    }
    return [...scores.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, k)
      .map(([i, score]) => ({ id: this.ids[i], score }));
  }
}
