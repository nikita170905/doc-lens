// Local models via transformers.js (WASM, CPU). Weights download once from Hugging Face and are cached.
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
    extractor = await t.pipeline("feature-extraction", MODELS.embed.id, { dtype: "q8", revision: MODELS.embed.revision, device: "wasm" });
  }
  return extractor;
}

export async function embedDocuments(texts) {
  const out = await (await getExtractor())(texts, { pooling: "cls", normalize: true });
  return out.tolist().map((v) => Float32Array.from(v));
}

export async function embedQuery(text) {
  return (await embedDocuments([QUERY_PREFIX + text]))[0];
}

export async function rerank(query, passages) {
  const t = await tf();
  if (!rerankModel) {
    tokenizer = await t.AutoTokenizer.from_pretrained(MODELS.rerank.id, { revision: MODELS.rerank.revision });
    rerankModel = await t.AutoModelForSequenceClassification.from_pretrained(MODELS.rerank.id, { dtype: "q8", revision: MODELS.rerank.revision, device: "wasm" });
  }
  const inputs = tokenizer(new Array(passages.length).fill(query), { text_pair: passages, padding: true, truncation: true, max_length: 512 });
  const { logits } = await rerankModel(inputs);
  return Array.from(logits.data);
}
