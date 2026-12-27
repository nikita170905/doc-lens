// End-to-end Groq refusal check on unanswerable dev questions.
// Uses the exact same retrieval, context caps, prompt, LLM call, and output validation
// as the app (RETRIEVAL.top = 8, RETRIEVAL.minRerankScore = -4). Never prints secrets.
// Run: node eval/check-refusals.mjs
import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, extname, resolve } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { pipeline, AutoTokenizer, AutoModelForSequenceClassification } from "@huggingface/transformers";
import { pdfTextItemsToLayoutItems } from "../public/js/core/pdftext.js";
import { groupLines, buildChunks } from "../public/js/core/layout.js";
import { BM25 } from "../public/js/core/bm25.js";
import { tokenize } from "../public/js/core/text.js";
import { rrf } from "../public/js/core/fusion.js";
import { MODELS, RETRIEVAL } from "../public/js/config.js";
import { buildContexts } from "../public/js/ask.js";
import { assessClaim } from "../public/js/core/verify.js";
import { buildMessages } from "../worker/prompt.js";
import { callLLM } from "../worker/llm.js";
import { validateModelOutput } from "../worker/validate.js";

const DEVICE = "cpu";
const cacheDir = resolve("eval/out/cache");
const DELAY_BETWEEN_CALLS_MS = 10000;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseIdsArg(argv) {
  const idx = argv.indexOf("--ids");
  if (idx === -1 || !argv[idx + 1]) return null;
  return new Set(argv[idx + 1].split(",").map((s) => s.trim()).filter(Boolean));
}

async function loadDevVars() {
  const vars = {};
  const raw = await readFile(resolve(".dev.vars"), "utf8");
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim().startsWith("#")) continue;
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return vars;
}

async function loadUnanswerableDev(goldDir) {
  const names = (await readdir(goldDir)).filter((name) => name.endsWith(".jsonl")).sort();
  const items = [];
  for (const name of names) {
    const raw = await readFile(resolve(goldDir, name), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const item = JSON.parse(line);
      if (item.split === "dev" && item.answerable === false) {
        items.push({ ...item, goldFile: name });
      }
    }
  }
  return items;
}

async function extractChunks(pdfPath) {
  const bytes = await readFile(pdfPath);
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    enableXfa: false,
    disableAutoFetch: true,
    standardFontDataUrl: `${resolve("public/vendor/pdfjs/standard_fonts").replace(/\\/g, "/")}/`,
  }).promise;
  const items = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    items.push(...pdfTextItemsToLayoutItems(content.items, pageNumber));
  }
  return buildChunks({ docId: basename(pdfPath), docTitle: basename(pdfPath, extname(pdfPath)), lines: groupLines(items) });
}

async function cacheVector(modelId, text, create) {
  await mkdir(cacheDir, { recursive: true });
  const key = createHash("sha256").update(`${modelId}\0${text}`).digest("hex");
  const path = resolve(cacheDir, `${key}.json`);
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {}
  const vector = await create(text);
  await writeFile(path, JSON.stringify(Array.from(vector)));
  return Array.from(vector);
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) sum += a[i] * b[i];
  return sum;
}

function randomNonce() {
  return Math.random().toString(36).slice(2, 12);
}

async function main() {
  const env = await loadDevVars();
  if (!env.GROQ_API_KEY) {
    console.error("GROQ_API_KEY missing in .dev.vars");
    process.exit(1);
  }
  console.log(`Groq model: ${env.GROQ_MODEL || "llama-3.1-8b-instant"}`);
  console.log(`Retrieval settings: top=${RETRIEVAL.top}, minRerankScore=${RETRIEVAL.minRerankScore}, per-doc=true`);

  const onlyIds = parseIdsArg(process.argv.slice(2));
  const allItems = await loadUnanswerableDev(resolve("eval/gold"));
  const items = onlyIds ? allItems.filter((i) => onlyIds.has(i.id)) : allItems;
  console.log(`Loaded ${items.length} unanswerable dev questions${onlyIds ? " (filtered by --ids)" : ""}.`);
  if (!items.length) return;

  const docs = [...new Set(items.map((i) => i.doc))].sort();
  const chunksByDoc = new Map();
  for (const doc of docs) {
    chunksByDoc.set(doc, await extractChunks(resolve("eval/corpus", doc)));
  }

  const extractor = await pipeline("feature-extraction", MODELS.embed.id, { dtype: "q8", revision: MODELS.embed.revision, device: DEVICE });
  const embed = async (text) => cacheVector(MODELS.embed.id, text, async (value) => {
    const out = await extractor(value, { pooling: "cls", normalize: true });
    return out.tolist()[0];
  });

  const rerankTokenizer = await AutoTokenizer.from_pretrained(MODELS.rerank.id, { revision: MODELS.rerank.revision });
  const rerank = await AutoModelForSequenceClassification.from_pretrained(MODELS.rerank.id, { dtype: "q8", revision: MODELS.rerank.revision, device: DEVICE });
  const rerankScores = async (question, passages) => {
    if (!passages.length) return [];
    const inputs = rerankTokenizer(new Array(passages.length).fill(question), { text_pair: passages, padding: true, truncation: true, max_length: 512 });
    const { logits } = await rerank(inputs);
    return Array.from(logits.data);
  };

  const vectorsByDoc = new Map();
  const bm25ByDoc = new Map();
  const byIdByDoc = new Map();
  for (const doc of docs) {
    const chunks = chunksByDoc.get(doc);
    const vectors = new Map();
    const bm25 = new BM25();
    const byId = new Map();
    for (const chunk of chunks) {
      const idxText = chunk.indexText ?? chunk.text ?? "";
      vectors.set(chunk.id, await embed(idxText));
      bm25.add(chunk.id, tokenize(idxText));
      byId.set(chunk.id, chunk);
    }
    vectorsByDoc.set(doc, vectors);
    bm25ByDoc.set(doc, bm25);
    byIdByDoc.set(doc, byId);
  }

  const results = [];
  for (const item of items) {
    const chunks = chunksByDoc.get(item.doc);
    const vectors = vectorsByDoc.get(item.doc);
    const bm25 = bm25ByDoc.get(item.doc);
    const byId = byIdByDoc.get(item.doc);

    const queryVector = await embed(item.question);
    const denseIds = chunks
      .map((chunk) => [chunk.id, dot(queryVector, vectors.get(chunk.id))])
      .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
      .slice(0, RETRIEVAL.candidates)
      .map(([id]) => id);
    const sparseIds = bm25.search(tokenize(item.question), RETRIEVAL.candidates).map((r) => r.id);
    const candidates = rrf([denseIds, sparseIds]).slice(0, RETRIEVAL.candidates).map((r) => r.id);
    const passages = candidates.map((id) => byId.get(id).text);
    const scores = await rerankScores(item.question, passages);
    const ranked = candidates
      .map((id, index) => ({ chunk: byId.get(id), score: scores[index] }))
      .sort((a, b) => b.score - a.score);
    const topRerankScore = ranked.length ? ranked[0].score : null;
    const rerankAbstain = topRerankScore === null || topRerankScore < RETRIEVAL.minRerankScore;

    const contexts = buildContexts(ranked.slice(0, RETRIEVAL.top));
    const apiContexts = contexts.map(({ id, text, page }) => ({ id, text, page }));
    const byCtxId = new Map(contexts.map((c) => [c.id, c]));

    let llmRes = null;
    let error = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const messages = buildMessages(item.question, apiContexts, randomNonce());
        const { provider, text } = await callLLM(env, messages);
        const validated = validateModelOutput(text, apiContexts);
        const claims = validated.claims.map((c) => {
          const cited = c.chunkIds.map((id) => byCtxId.get(id));
          const tables = cited.map((x) => x.chunk.table).filter(Boolean);
          const check = assessClaim(c, cited.map((x) => x.text), tables);
          return { text: c.text, quote: c.quote, chunkIds: c.chunkIds, quoteFound: c.quoteFound, status: check.status };
        });
        llmRes = { provider, abstain: validated.abstain, reason: validated.reason, dropped: validated.dropped, claims };
        error = null;
        break;
      } catch (e) {
        error = e.message;
        if (attempt === 1 && String(e.message).includes("groq_status_429")) {
          console.log(`[${item.id}] hit 429, waiting 20s before retry...`);
          await sleep(20000);
          continue;
        }
        break;
      }
    }
    if (results.length + 1 < items.length) await sleep(DELAY_BETWEEN_CALLS_MS);

    const row = {
      id: item.id,
      doc: item.doc,
      question: item.question,
      topRerankScore: topRerankScore === null ? null : Number(topRerankScore.toFixed(3)),
      rerankAbstain,
      contextsSent: contexts.length,
      llmAbstain: llmRes ? llmRes.abstain : null,
      claimCount: llmRes ? llmRes.claims.length : null,
      dropped: llmRes ? llmRes.dropped : null,
      reason: llmRes ? llmRes.reason : error,
      claims: llmRes ? llmRes.claims : [],
      error,
    };
    results.push(row);
    console.log(`[${row.id}] rerank=${row.topRerankScore} (${row.rerankAbstain ? "gate-abstain" : "pass"}) llmAbstain=${row.llmAbstain} claims=${row.claimCount} dropped=${row.dropped} reason=${JSON.stringify(row.reason)}`);
  }

  await mkdir(resolve("eval/out"), { recursive: true });
  const outPath = resolve("eval/out/dev-refusals.json");
  let merged = results;
  if (onlyIds) {
    try {
      const prev = JSON.parse(await readFile(outPath, "utf8"));
      const byId = new Map((prev.results || []).map((r) => [r.id, r]));
      for (const r of results) byId.set(r.id, r);
      merged = allItems.map((i) => byId.get(i.id)).filter(Boolean);
    } catch {}
  }
  await writeFile(outPath, JSON.stringify({ model: env.GROQ_MODEL || "llama-3.1-8b-instant", top: RETRIEVAL.top, minRerankScore: RETRIEVAL.minRerankScore, results: merged }, null, 2));

  const refusedByGate = merged.filter((r) => r.rerankAbstain).length;
  const refusedByLLM = merged.filter((r) => r.llmAbstain === true).length;
  const refusedCombined = merged.filter((r) => r.rerankAbstain || r.llmAbstain === true).length;
  console.log(`\nSummary (n=${merged.length} unanswerable dev items):`);
  console.log(`- Rerank gate (< ${RETRIEVAL.minRerankScore}): ${refusedByGate}/${merged.length}`);
  console.log(`- LLM abstained: ${refusedByLLM}/${merged.length}`);
  console.log(`- Combined (rerank gate OR LLM): ${refusedCombined}/${merged.length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
