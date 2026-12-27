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
import { buildContexts } from "../public/js/ask.js";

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
    if (key === "--per-doc") {
      args.perDoc = true;
      i += 1;
      continue;
    }
    if (!["--config", "--split", "--doc"].includes(key)) throw new Error(`Unknown option: ${key}`);
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${key}`);
    args[key] = value;
    i += 2;
  }
  if (!["--config", "--split"].every((key) => args[key])) throw new Error("Usage: node eval/run.mjs --config dense|bm25|hybrid|hybrid-rerank --split dev|test|all [--doc <name>] [--no-section] [--per-doc] [--debug]");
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

const MAX_PASSAGES = 8;

function chunkBody(chunk) {
  return chunk.type === "table_row" && chunk.table?.header?.length
    ? `${chunk.table.header.join(" | ")}\n${chunk.text}`
    : (chunk.text ?? "");
}

export function contextChars(chunk) {
  return chunkBody(chunk).length;
}

function mergeSamePageAdjacent(selected, posById, rankById, pageBestRank) {
  const sorted = [...selected].sort((a, b) => (posById.get(a.id) ?? 0) - (posById.get(b.id) ?? 0));
  const groups = [];
  for (const c of sorted) {
    const pos = posById.get(c.id);
    const prev = groups.at(-1);
    if (prev && prev.page === c.page && pos === prev.endPos + 1) {
      prev.endPos = pos;
      prev.parts.push(c);
      prev.bestRank = Math.min(prev.bestRank, rankById.get(c.id) ?? Infinity);
    } else {
      groups.push({ page: c.page, startPos: pos ?? 0, endPos: pos ?? 0, parts: [c], bestRank: rankById.get(c.id) ?? Infinity });
    }
  }
  return groups
    .map((g) => {
      const rank = Number.isFinite(g.bestRank) ? g.bestRank : (pageBestRank.get(g.page) ?? Infinity) + 0.5;
      const chunk = g.parts.length === 1
        ? g.parts[0]
        : {
          id: g.parts.map((p) => p.id).join("+"),
          docId: g.parts[0].doc ?? g.parts[0].docId,
          page: g.page,
          type: "merged",
          text: g.parts.map((p) => chunkBody(p)).join("\n"),
        };
      return { chunk, rank, startPos: g.startPos };
    })
    .sort((a, b) => a.rank - b.rank || a.startPos - b.startPos)
    .map((entry) => entry.chunk);
}

function capPassages(passages) {
  return buildContexts(passages.slice(0, MAX_PASSAGES).map((chunk) => ({ chunk })));
}

export function compareContextSets(answerableRanks, chunks) {
  const byDoc = new Map();
  const posById = new Map();
  for (const chunk of chunks) {
    const doc = chunk.doc ?? chunk.docId;
    if (!byDoc.has(doc)) byDoc.set(doc, []);
    const list = byDoc.get(doc);
    posById.set(chunk.id, list.length);
    list.push(chunk);
  }
  const dedupe = (list) => {
    const seen = new Set();
    return list.filter((c) => c && !seen.has(c.id) && (seen.add(c.id), true));
  };
  const makeBucket = (label) => ({ label, hits: 0, totals: [], recovered: [] });
  const sets = {
    a: { label: "a) top 5 (current)", uncapped: makeBucket("uncapped"), capped: makeBucket("capped") },
    b: { label: "b) top 10", uncapped: makeBucket("uncapped"), capped: makeBucket("capped") },
    c: { label: "c) top 5 + prev/next chunk", uncapped: makeBucket("uncapped"), capped: makeBucket("capped") },
    d: { label: "d) top 5 + all chunks on same pages", uncapped: makeBucket("uncapped"), capped: makeBucket("capped") },
  };
  for (const { item, ranked, rankedTop10 } of answerableRanks) {
    const top5 = dedupe(ranked.slice(0, 5));
    const top10 = dedupe((rankedTop10 || ranked).slice(0, 10));
    const rankById = new Map(top5.map((c, i) => [c.id, i]));
    const pageBestRank = new Map();
    top5.forEach((c, i) => { if (!pageBestRank.has(c.page)) pageBestRank.set(c.page, i); });
    const docChunks = byDoc.get(item.doc) || [];
    const neighbors = [];
    for (const c of top5) {
      const pos = posById.get(c.id);
      if (pos === undefined) continue;
      if (pos > 0) neighbors.push(docChunks[pos - 1]);
      neighbors.push(c);
      if (pos + 1 < docChunks.length) neighbors.push(docChunks[pos + 1]);
    }
    const pages = new Set(top5.map((c) => c.page));
    const samePages = docChunks.filter((c) => pages.has(c.page));
    const rawSets = {
      a: top5,
      b: top10,
      c: mergeSamePageAdjacent(dedupe(neighbors), posById, rankById, pageBestRank),
      d: mergeSamePageAdjacent(dedupe([...top5, ...samePages]), posById, rankById, pageBestRank),
    };
    const top5HitUncapped = relevantChunkIds(item, rawSets.a).length > 0;
    const top5Capped = capPassages(rawSets.a).map((ctx) => ({ id: ctx.id, docId: item.doc, page: ctx.page, text: ctx.text }));
    const top5HitCapped = relevantChunkIds(item, top5Capped).length > 0;
    for (const key of ["a", "b", "c", "d"]) {
      const uncapped = rawSets[key];
      const uHit = relevantChunkIds(item, uncapped).length > 0;
      if (uHit) {
        sets[key].uncapped.hits += 1;
        if (key !== "a" && !top5HitUncapped) sets[key].uncapped.recovered.push(item.id);
      }
      sets[key].uncapped.totals.push(uncapped.reduce((sum, c) => sum + contextChars(c), 0));

      const cappedCtx = capPassages(uncapped);
      const cappedChunks = cappedCtx.map((ctx) => ({ id: ctx.id, docId: item.doc, page: ctx.page, text: ctx.text }));
      const cHit = relevantChunkIds(item, cappedChunks).length > 0;
      if (cHit) {
        sets[key].capped.hits += 1;
        if (key !== "a" && !top5HitCapped) sets[key].capped.recovered.push(item.id);
      }
      sets[key].capped.totals.push(cappedCtx.reduce((sum, ctx) => sum + ctx.text.length, 0));
    }
  }
  const finalize = (b) => {
    const n = b.totals.length;
    return {
      hits: b.hits,
      total: n,
      meanChars: n ? b.totals.reduce((x, y) => x + y, 0) / n : 0,
      maxChars: n ? Math.max(...b.totals) : 0,
      recovered: b.recovered,
    };
  };
  const out = {};
  for (const [key, s] of Object.entries(sets)) {
    const uncapped = finalize(s.uncapped);
    const capped = finalize(s.capped);
    out[key] = { label: s.label, ...uncapped, uncapped, capped };
  }
  return out;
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

export async function evaluateItems({ config, gold, chunks, debug = false, includeSection = true, perDoc = false, embed = null, rerankScores = null }) {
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
    const itemChunks = perDoc ? chunks.filter((chunk) => (chunk.doc ?? chunk.docId) === item.doc) : chunks;
    const bm25Filter = perDoc ? (id) => (byId.get(id)?.doc ?? byId.get(id)?.docId) === item.doc : null;
    if (!item.answerable) {
      if (!needsRerank) {
        unanswerable.push({ id: item.id, doc: item.doc, goldFile: item.goldFile, topRerankScore: null });
        continue;
      }
      const queryVector = await embed(item.question);
      const denseIds = itemChunks.map((chunk) => [chunk.id, dot(queryVector, vectors.get(chunk.id))]).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([id]) => id);
      const sparseIds = bm25.search(tokenize(item.question), 20, bm25Filter).map((result) => result.id);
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
      denseIds = itemChunks
        .map((chunk) => [chunk.id, dot(queryVector, vectors.get(chunk.id))])
        .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
        .slice(0, 20)
        .map(([id]) => id);
    }
    const sparseIds = config !== "dense" ? bm25.search(tokenize(item.question), 20, bm25Filter).map((result) => result.id) : [];
    let rankedIds;
    if (config === "dense") rankedIds = denseIds;
    else if (config === "bm25") rankedIds = sparseIds;
    else rankedIds = rrf([denseIds, sparseIds]).slice(0, 20).map((result) => result.id);

    let topRerankScore = null;
    if (needsRerank) {
      if (!rerankScores) throw new Error(`Reranker required for config: ${config}`);
      const passages = rankedIds.slice(0, 20).map((id) => byId.get(id).text);
      const scores = await rerankScores(item.question, passages);
      topRerankScore = scores.length ? Math.max(...scores) : null;
      rankedIds = rankedIds.map((id, index) => ({ id, score: scores[index] })).sort((a, b) => b.score - a.score).map((result) => result.id);
    }
    const ranked = rankedIds.slice(0, 5).map((id) => byId.get(id)).filter(Boolean);
    const rankedTop10 = needsRerank ? rankedIds.slice(0, 10).map((id) => byId.get(id)).filter(Boolean) : null;
    if (debug) printDebugItem(item, ranked, chunks);
    answerableRanks.push({ item, ranked, ...(needsRerank ? { topRerankScore, rankedTop10 } : {}) });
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
  const perDoc = Boolean(args.perDoc);
  console.log(`Section prefix in indexText: ${includeSection ? "ON" : "OFF"}`);
  console.log(`Retrieval scope: ${perDoc ? "per-document (item.doc)" : "all corpus documents"}`);
  const { answerableRanks, unanswerable } = await evaluateItems({
    config,
    gold,
    chunks,
    debug: Boolean(args.debug),
    includeSection,
    perDoc,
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
  const itemsWithHitTop8 = needsRerank
    ? answerableRanks.filter(({ item, rankedTop10, ranked }) => relevantChunkIds(item, (rankedTop10 || ranked).slice(0, 8)).length > 0).length
    : null;
  const itemsWithHitTop8Capped = needsRerank
    ? answerableRanks.filter(({ item, rankedTop10, ranked }) => {
      const ctx = capPassages((rankedTop10 || ranked).slice(0, 8));
      const ctxChunks = ctx.map((c) => ({ id: c.id, docId: item.doc, page: c.page, text: c.text }));
      return relevantChunkIds(item, ctxChunks).length > 0;
    }).length
    : null;
  if (itemsWithHitTop8 !== null) {
    console.log(`Items with a hit in top 8: ${itemsWithHitTop8} of ${answerableRanks.length}`);
    console.log(`Items with a hit in top 8 (app limits 8/1500/9000): ${itemsWithHitTop8Capped} of ${answerableRanks.length}`);
  }
  const unreachableIds = unreachableAnswerableItemIds(answerableRanks, chunks);
  console.log(`Unreachable items (no chunk matches gold doc+page+quote): ${unreachableIds.length ? unreachableIds.join(", ") : "none"}`);
  console.log("\nBy gold file");
  console.log(formatMarkdownTable(Object.entries(byGoldFile).map(([name, values]) => row(name, values))));
  console.log("\nBy document");
  console.log(formatMarkdownTable(Object.entries(byDoc).map(([name, values]) => row(name, values))));
  if (needsRerank && args["--split"] === "dev" && answerableRanks.length) {
    console.log("\nAnswerable dev items (top rerank score, top-5 hit):");
    for (const { item, ranked, topRerankScore } of answerableRanks) {
      const score = topRerankScore === null || topRerankScore === undefined ? "N/A" : topRerankScore.toFixed(6);
      const hitTop5 = relevantChunkIds(item, ranked).length > 0;
      console.log(`- ${item.id} (${item.doc}; ${item.goldFile}): top rerank score ${score} | hitTop5=${hitTop5}`);
    }
  }
  if (needsRerank && args["--split"] === "dev" && perDoc && answerableRanks.length) {
    const cmp = compareContextSets(answerableRanks, chunks);
    console.log("\nContext-set comparison (hybrid-rerank, dev, --per-doc):");
    console.log("| Set | Mode | Hits | Mean chars | Max chars | Recovered top-5 misses |");
    console.log("|---|---|---:|---:|---:|---|");
    for (const key of ["a", "b", "c", "d"]) {
      const s = cmp[key];
      for (const mode of ["uncapped", "capped"]) {
        const m = s[mode];
        const label = mode === "capped" ? "app limits (8/1500/9000)" : "uncapped";
        console.log(`| ${s.label} | ${label} | ${m.hits} / ${m.total} | ${Math.round(m.meanChars)} | ${m.maxChars} | ${m.recovered.length ? m.recovered.join(", ") : "none"} |`);
      }
    }
  }
  if (unanswerable.length) console.log("\nUnanswerable items:");
  for (const item of unanswerable) {
    const score = item.topRerankScore === null ? "N/A" : item.topRerankScore.toFixed(6);
    console.log(`- ${item.id} (${item.doc}; ${item.goldFile}): top rerank score ${score}`);
  }

  await mkdir(resolve("eval/out"), { recursive: true });
  const docSuffix = args["--doc"] ? `-${basename(args["--doc"], extname(args["--doc"]))}` : "";
  const ablationSuffix = includeSection ? "" : "-no-section";
  const perDocSuffix = perDoc ? "-per-doc" : "";
  const output = {
    config: args["--config"],
    split: args["--split"],
    includeSection,
    perDoc,
    ...(args["--doc"] ? { doc: args["--doc"] } : {}),
    metrics,
    n: answerableRanks.length,
    hitsAt5: itemsWithHitTop5,
    ...(itemsWithHitTop8 !== null ? { hitsAt8: itemsWithHitTop8, hitsAt8Capped: itemsWithHitTop8Capped } : {}),
    byGoldFile,
    byDoc,
    unanswerable,
  };
  await writeFile(resolve("eval/out", `${args["--config"]}-${args["--split"]}${docSuffix}${ablationSuffix}${perDocSuffix}.json`), JSON.stringify(output, null, 2));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) await main();
