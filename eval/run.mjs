import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { pipeline, AutoTokenizer, AutoModelForSequenceClassification } from "@huggingface/transformers";
import { pdfTextItemsToLayoutItems } from "../public/js/core/pdftext.js";
import { groupLines, buildChunks } from "../public/js/core/layout.js";
import { BM25 } from "../public/js/core/bm25.js";
import { normalizeForMatch, tokenize } from "../public/js/core/text.js";
import { rrf } from "../public/js/core/fusion.js";
import { reciprocalRank, ndcgAtK, bootstrapCI } from "./metrics.js";
import { checkHit, relevantChunkIds, recallForItem, unreachableAnswerableItemIds, formatMarkdownTable } from "./eval-core.js";

const DEVICE = "cpu";
const EMBED_MODEL = "Xenova/bge-small-en-v1.5";
const EMBED_REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3";
const RERANK_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2";
const RERANK_REVISION = "a09144355adeed5f58c8ed011d209bf8ee5a1fec";
const cacheDir = resolve("eval/out/cache");

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length;) {
    const key = argv[i];
    if (key === "--debug") {
      args.debug = true;
      i += 1;
      continue;
    }
    if (key === "--no-section") {
      args.noSection = true;
      i += 1;
      continue;
    }
    if (!["--config", "--split", "--doc"].includes(key)) throw new Error(`Unknown option: ${key}`);
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${key}`);
    args[key] = value;
    i += 2;
  }
  if (!["--config", "--split"].every((key) => args[key])) throw new Error("Usage: node eval/run.mjs --config dense|bm25|hybrid|hybrid-rerank --split dev|test|all [--doc <name>] [--debug]");
  if (!["dense", "bm25", "hybrid", "hybrid-rerank"].includes(args["--config"])) throw new Error("Invalid --config");
  if (!["dev", "test", "all"].includes(args["--split"])) throw new Error("Invalid --split");
  return args;
}

async function loadGoldFiles(goldDir) {
  const names = (await readdir(goldDir)).filter((name) => name.endsWith(".jsonl")).sort();
  const sets = [];
  for (const name of names) {
    const raw = await readFile(resolve(goldDir, name), "utf8");
    const items = raw.split(/\r?\n/).filter(Boolean).map((line) => ({
      ...JSON.parse(line),
      goldFile: name,
    }));
    sets.push({ name, items });
  }
  return sets;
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

function metricsFor(records) {
  const hitIds = records.map(({ item, ranked }) => relevantChunkIds(item, ranked));
  return {
    recallAt1: bootstrapCI(records.map(({ ranked }, index) => recallForItem(ranked.map((chunk) => chunk.id), hitIds[index], 1))),
    recallAt3: bootstrapCI(records.map(({ ranked }, index) => recallForItem(ranked.map((chunk) => chunk.id), hitIds[index], 3))),
    recallAt5: bootstrapCI(records.map(({ ranked }, index) => recallForItem(ranked.map((chunk) => chunk.id), hitIds[index], 5))),
    mrr: bootstrapCI(records.map(({ ranked }, index) => reciprocalRank(ranked.map((chunk) => chunk.id), hitIds[index]))),
    ndcgAt5: bootstrapCI(records.map(({ ranked }, index) => ndcgAtK(ranked.map((chunk) => chunk.id), hitIds[index], 5))),
  };
}

function printDebugItem(item, ranked, chunks) {
  const quote = normalizeForMatch(item.gold.quote ?? "");
  console.log(`[debug] item id=${item.id} gold.doc=${JSON.stringify(item.doc)} gold.page=${item.gold.page} quote=${JSON.stringify(quote.slice(0, 60))}`);
  ranked.forEach((chunk, index) => {
    const chunkDoc = chunk.doc ?? chunk.docId;
    const { docOk, pageOk, quoteOk } = checkHit(chunk, item);
    console.log(`[debug] rank=${index + 1} chunk.doc=${JSON.stringify(chunkDoc)} page=${chunk.page} text=${JSON.stringify(chunk.text.slice(0, 80))} docOk=${docOk} pageOk=${pageOk} quoteOk=${quoteOk}`);
  });
  const matchingChunks = chunks.filter((chunk) => checkHit(chunk, item).quoteOk);
  if (!matchingChunks.length) {
    console.log("NO CHUNK CONTAINS THE QUOTE");
    return;
  }
  for (const chunk of matchingChunks) {
    console.log(`[debug] quote chunk.doc=${JSON.stringify(chunk.doc ?? chunk.docId)} page=${chunk.page}`);
  }
}

export function chunkTextForIndex(chunk, includeSection = true) {
  const indexText = chunk.indexText ?? chunk.text ?? "";
  if (includeSection || !chunk.section) return indexText;
  const match = indexText.match(/^\[([^\]]+)\]\s*(.*)$/s);
  if (!match) return indexText;
  const parts = match[1].split(" > ");
  const docOnly = parts[0];
  return `[${docOnly}] ${match[2]}`;
}

export async function evaluateItems({ config, gold, chunks, debug = false, includeSection = true, embed = null, rerankScores = null }) {
  const needsEmbed = config !== "bm25";
  const needsRerank = config === "hybrid-rerank";
  const vectors = new Map();
  if (needsEmbed) {
    if (!embed) throw new Error(`Embedding model required for config: ${config}`);
    for (const chunk of chunks) vectors.set(chunk.id, await embed(chunkTextForIndex(chunk, includeSection)));
  }
  const bm25 = new BM25();
  if (config !== "dense") {
    for (const chunk of chunks) bm25.add(chunk.id, tokenize(chunkTextForIndex(chunk, includeSection)));
  }
  const byId = new Map(chunks.map((chunk) => [chunk.id, chunk]));

  const answerableRanks = [];
  const unanswerable = [];
  for (const item of gold) {
    if (!item.answerable) {
      if (!needsRerank) {
        unanswerable.push({ id: item.id, doc: item.doc, goldFile: item.goldFile, topRerankScore: null });
        continue;
      }
      const queryVector = await embed(item.question);
      const denseIds = chunks.map((chunk) => [chunk.id, dot(queryVector, vectors.get(chunk.id))]).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([id]) => id);
      const sparseIds = bm25.search(tokenize(item.question), 20).map((result) => result.id);
      const candidates = rrf([denseIds, sparseIds]).slice(0, 20).map((result) => result.id);
      const passages = candidates.map((id) => byId.get(id).text);
      if (passages.length) {
        const scores = await rerankScores(item.question, passages);
        unanswerable.push({ id: item.id, doc: item.doc, goldFile: item.goldFile, topRerankScore: [...scores].sort((a, b) => b - a)[0] });
      } else {
        unanswerable.push({ id: item.id, doc: item.doc, goldFile: item.goldFile, topRerankScore: null });
      }
      continue;
    }

    let denseIds = [];
    if (needsEmbed) {
      const queryVector = await embed(item.question);
      denseIds = chunks
        .map((chunk) => [chunk.id, dot(queryVector, vectors.get(chunk.id))])
        .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
        .slice(0, 20)
        .map(([id]) => id);
    }
    const sparseIds = config !== "dense" ? bm25.search(tokenize(item.question), 20).map((result) => result.id) : [];
    let rankedIds;
    if (config === "dense") rankedIds = denseIds;
    else if (config === "bm25") rankedIds = sparseIds;
    else rankedIds = rrf([denseIds, sparseIds]).slice(0, 20).map((result) => result.id);

    if (needsRerank) {
      if (!rerankScores) throw new Error(`Reranker required for config: ${config}`);
      const passages = rankedIds.slice(0, 20).map((id) => byId.get(id).text);
      const scores = await rerankScores(item.question, passages);
      rankedIds = rankedIds.map((id, index) => ({ id, score: scores[index] })).sort((a, b) => b.score - a.score).map((result) => result.id);
    }
    const ranked = rankedIds.slice(0, 5).map((id) => byId.get(id)).filter(Boolean);
    if (debug) printDebugItem(item, ranked, chunks);
    answerableRanks.push({ item, ranked });
  }
  return { answerableRanks, unanswerable };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = args["--config"];
  const needsEmbed = config !== "bm25";
  const needsRerank = config === "hybrid-rerank";
  console.log(needsEmbed || needsRerank
    ? `Evaluator model settings: device=${DEVICE}, dtype=q8`
    : "Evaluator model settings: config=bm25 (sparse only, no neural models)");
  const goldSets = await loadGoldFiles(resolve("eval/gold"));
  const allGold = goldSets.flatMap((set) => set.items);
  const splitCounts = [...new Set(allGold.map((item) => item.split))].sort().map((split) => (
    `${split}=${allGold.filter((item) => item.split === split && item.answerable).length}`
  ));
  console.log(`Answerable items per split: ${splitCounts.join(", ")}`);
  console.log('Recall@k shows N/A when every per-item recall is null: recallAtK returns null via "if (gold.length === 0) return null;", and bootstrapCI returns an N/A result via "if (v.length === 0) return { mean: null, low: null, high: null, n: 0 };".');
  const corpusDir = resolve("eval/corpus");
  const pdfNames = (await readdir(corpusDir)).filter((name) => name.endsWith(".pdf")).sort();
  const missingDocs = [...new Set(allGold.map((item) => item.doc))].filter((doc) => !pdfNames.includes(doc));
  if (missingDocs.length) throw new Error(`Gold documents not found in eval/corpus: ${missingDocs.join(", ")}`);
  const gold = allGold.filter((item) => (
    (args["--split"] === "all" || item.split === args["--split"])
    && (!args["--doc"] || item.doc === args["--doc"])
  ));
  if (!gold.length) throw new Error("No gold items match the selected split and document");
  const chunks = [];
  for (const name of pdfNames) chunks.push(...await extractChunks(resolve(corpusDir, name)));

  let embed = null;
  if (needsEmbed) {
    const extractor = await pipeline("feature-extraction", EMBED_MODEL, { dtype: "q8", revision: EMBED_REVISION, device: DEVICE });
    embed = async (text) => cacheVector(EMBED_MODEL, text, async (value) => {
      const out = await extractor(value, { pooling: "cls", normalize: true });
      return out.tolist()[0];
    });
  }

  let rerankScores = null;
  if (needsRerank) {
    const rerankTokenizer = await AutoTokenizer.from_pretrained(RERANK_MODEL, { revision: RERANK_REVISION });
    const rerank = await AutoModelForSequenceClassification.from_pretrained(RERANK_MODEL, { dtype: "q8", revision: RERANK_REVISION, device: DEVICE });
    rerankScores = async (question, passages) => {
      if (!passages.length) return [];
      const inputs = rerankTokenizer(new Array(passages.length).fill(question), { text_pair: passages, padding: true, truncation: true, max_length: 512 });
      const { logits } = await rerank(inputs);
      return Array.from(logits.data);
    };
  }

  const includeSection = !args.noSection;
  console.log(`Section prefix in indexText: ${includeSection ? "ON" : "OFF"}`);
  const { answerableRanks, unanswerable } = await evaluateItems({
    config,
    gold,
    chunks,
    debug: Boolean(args.debug),
    includeSection,
    embed,
    rerankScores,
  });

  const metrics = metricsFor(answerableRanks);
  const byGoldFile = Object.fromEntries([...new Set(gold.map((item) => item.goldFile))].map((goldFile) => [
    goldFile,
    metricsFor(answerableRanks.filter(({ item }) => item.goldFile === goldFile)),
  ]));
  const byDoc = Object.fromEntries([...new Set(gold.map((item) => item.doc))].map((doc) => [
    doc,
    metricsFor(answerableRanks.filter(({ item }) => item.doc === doc)),
  ]));
  const fmt = (result) => result.mean === null ? "N/A" : `${result.mean.toFixed(3)} [${result.low === null ? "N/A" : result.low.toFixed(3)}, ${result.high === null ? "N/A" : result.high.toFixed(3)}]`;
  const row = (label, values) => ({
    config: label,
    recallAt1: fmt(values.recallAt1),
    recallAt3: fmt(values.recallAt3),
    recallAt5: fmt(values.recallAt5),
    mrr: fmt(values.mrr),
    ndcgAt5: fmt(values.ndcgAt5),
  });
  console.log("Overall");
  console.log(formatMarkdownTable([row(args["--config"], metrics)]));
  console.log(`n=${answerableRanks.length}`);
  const itemsWithHitTop5 = answerableRanks.filter(({ item, ranked }) => relevantChunkIds(item, ranked).length > 0).length;
  console.log(`Items with a hit in top 5: ${itemsWithHitTop5} of ${answerableRanks.length}`);
  const unreachableIds = unreachableAnswerableItemIds(answerableRanks, chunks);
  console.log(`Unreachable items (no chunk matches gold doc+page+quote): ${unreachableIds.length ? unreachableIds.join(", ") : "none"}`);
  console.log("\nBy gold file");
  console.log(formatMarkdownTable(Object.entries(byGoldFile).map(([name, values]) => row(name, values))));
  console.log("\nBy document");
  console.log(formatMarkdownTable(Object.entries(byDoc).map(([name, values]) => row(name, values))));
  if (unanswerable.length) console.log("\nUnanswerable items:");
  for (const item of unanswerable) {
    const score = item.topRerankScore === null ? "N/A" : item.topRerankScore.toFixed(6);
    console.log(`- ${item.id} (${item.doc}; ${item.goldFile}): top rerank score ${score}`);
  }

  await mkdir(resolve("eval/out"), { recursive: true });
  const docSuffix = args["--doc"] ? `-${basename(args["--doc"], extname(args["--doc"]))}` : "";
  const ablationSuffix = includeSection ? "" : "-no-section";
  const output = {
    config: args["--config"],
    split: args["--split"],
    includeSection,
    ...(args["--doc"] ? { doc: args["--doc"] } : {}),
    metrics,
    byGoldFile,
    byDoc,
    unanswerable,
  };
  await writeFile(resolve("eval/out", `${args["--config"]}-${args["--split"]}${docSuffix}${ablationSuffix}.json`), JSON.stringify(output, null, 2));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) await main();
