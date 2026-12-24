// Bridge to the dedicated embedding/reranking Web Worker (public/js/embed-worker.js).
// Only this bridge file and embed-worker.js may use worker postMessage / message listeners.
let worker = null;
let nextId = 1;
const pending = new Map();

function rejectAll(error) {
  for (const { reject } of pending.values()) reject(error);
  pending.clear();
}

function resetWorker(error) {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  rejectAll(error);
}

function isValidResponse(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (!Number.isInteger(data.id) || data.id < 1) return false;
  if (typeof data.ok !== "boolean") return false;
  if (!data.ok) return typeof data.error === "string";
  return "result" in data;
}

function getWorker() {
  if (!worker) {
    const w = new Worker("/js/embed-worker.js", { type: "module" });
    w.addEventListener("message", (event) => {
      const data = event.data;
      if (!isValidResponse(data)) {
        resetWorker(new Error("Invalid response from model worker."));
        return;
      }
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.ok) entry.resolve(data.result);
      else entry.reject(new Error(data.error || "Model worker failed."));
    });
    w.addEventListener("error", (event) => {
      resetWorker(new Error(event.message || "Model worker crashed."));
    });
    w.addEventListener("messageerror", () => {
      resetWorker(new Error("Model worker returned an unreadable message."));
    });
    worker = w;
  }
  return worker;
}

function callWorker(payload) {
  const id = nextId++;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      w.postMessage({ id, ...payload });
    } catch (error) {
      pending.delete(id);
      reject(error instanceof Error ? error : new Error("Failed to send message to model worker."));
    }
  });
}

export async function embedDocuments(texts) {
  const result = await callWorker({ op: "embedDocuments", texts });
  if (!Array.isArray(result) || !result.every((v) => v instanceof Float32Array)) {
    throw new Error("Invalid embedding response from model worker.");
  }
  return result;
}

export async function embedQuery(text) {
  const result = await callWorker({ op: "embedQuery", text });
  if (!(result instanceof Float32Array)) {
    throw new Error("Invalid query embedding response from model worker.");
  }
  return result;
}

export async function rerank(query, passages) {
  const result = await callWorker({ op: "rerank", query, passages });
  if (!Array.isArray(result) || !result.every((v) => typeof v === "number" && Number.isFinite(v))) {
    throw new Error("Invalid rerank response from model worker.");
  }
  return result;
}
