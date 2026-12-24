// Dedicated module Web Worker for local Transformers.js embeddings and reranking (WASM, CPU).
// Only this worker and public/js/embed.js may use worker postMessage / message listeners.
import { MODELS, QUERY_PREFIX } from "./config.js";

let lib;
let extractor;
let rerankModel;
let tokenizer;

async function tf() {
  if (!lib) {
    lib = await import("/vendor/transformers/transformers.min.js");
    lib.env.allowLocalModels = false;
    lib.env.useBrowserCache = true;
    lib.env.useWasmCache = false;
    // Load the factory from its URL; the strict CSP blocks the cache's blob URL.
    lib.env.backends.onnx.wasm.wasmPaths = {
      mjs: "/vendor/ort/ort-wasm-simd-threaded.mjs",
      wasm: "/vendor/ort/ort-wasm-simd-threaded.wasm",
    };
    lib.env.backends.onnx.wasm.numThreads = 1; // multi-threading would need cross-origin isolation
  }
  return lib;
}

async function getExtractor() {
  if (!extractor) {
    const t = await tf();
    extractor = await t.pipeline("feature-extraction", MODELS.embed.id, {
      dtype: "q8",
      revision: MODELS.embed.revision,
      device: "wasm",
    });
  }
  return extractor;
}

async function runEmbedDocuments(texts) {
  const out = await (await getExtractor())(texts, { pooling: "cls", normalize: true });
  return out.tolist().map((v) => Float32Array.from(v));
}

async function runRerank(query, passages) {
  const t = await tf();
  if (!rerankModel) {
    tokenizer = await t.AutoTokenizer.from_pretrained(MODELS.rerank.id, { revision: MODELS.rerank.revision });
    rerankModel = await t.AutoModelForSequenceClassification.from_pretrained(MODELS.rerank.id, {
      dtype: "q8",
      revision: MODELS.rerank.revision,
      device: "wasm",
    });
  }
  const inputs = tokenizer(new Array(passages.length).fill(query), {
    text_pair: passages,
    padding: true,
    truncation: true,
    max_length: 512,
  });
  const { logits } = await rerankModel(inputs);
  return Array.from(logits.data);
}

function isStringArray(v) {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

function validateRequest(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "Invalid worker message.";
  if (!Number.isInteger(data.id) || data.id < 1) return "Invalid request id.";
  if (data.op === "embedDocuments") {
    return isStringArray(data.texts) ? null : "Invalid embedDocuments payload.";
  }
  if (data.op === "embedQuery") {
    return typeof data.text === "string" ? null : "Invalid embedQuery payload.";
  }
  if (data.op === "rerank") {
    return typeof data.query === "string" && isStringArray(data.passages) ? null : "Invalid rerank payload.";
  }
  return "Unknown worker operation.";
}

self.addEventListener("message", async (event) => {
  const data = event.data;
  const err = validateRequest(data);
  if (err) {
    const id = Number.isInteger(data?.id) ? data.id : null;
    self.postMessage({ id, ok: false, error: err });
    return;
  }
  try {
    if (data.op === "embedDocuments") {
      const vectors = await runEmbedDocuments(data.texts);
      self.postMessage({ id: data.id, ok: true, result: vectors }, vectors.map((v) => v.buffer));
    } else if (data.op === "embedQuery") {
      const [vec] = await runEmbedDocuments([QUERY_PREFIX + data.text]);
      self.postMessage({ id: data.id, ok: true, result: vec }, [vec.buffer]);
    } else if (data.op === "rerank") {
      const scores = await runRerank(data.query, data.passages);
      self.postMessage({ id: data.id, ok: true, result: scores });
    }
  } catch (error) {
    self.postMessage({ id: data.id, ok: false, error: error instanceof Error ? error.message : "Worker model call failed." });
  }
});
