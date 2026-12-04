export const MODELS = {
  embed: { id: "Xenova/bge-small-en-v1.5", revision: "ea104dacec62c0de699686887e3f920caeb4f3e3" },
  rerank: { id: "Xenova/ms-marco-MiniLM-L-6-v2", revision: "a09144355adeed5f58c8ed011d209bf8ee5a1fec" },
};
export const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";
export const RETRIEVAL = {
  candidates: 20, // per list before fusion
  top: 5, // passages sent to the language model
  // Raw cross-encoder logit below which we abstain. A starting point: calibrate it on the dev split.
  minRerankScore: -4,
  maxContextChars: 1500,
  maxTotalContextChars: 9000,
};
export const INGEST = { maxBytes: 30 * 1024 * 1024, maxPages: 300, embedBatch: 16 };
