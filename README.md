# DocLens

Ask questions about a long PDF and check every claim in the answer against the source.

Each claim is marked **Supported**, **Partly supported** or **Unsupported**, and links to the highlighted passage on the page.

**Status:** v1 complete locally; not deployed.

## How it works

1. The browser reads the PDF with pdf.js and splits it into passages, keeping headings, page numbers and table rows.
2. Embedding and reranking models run in a dedicated Web Worker on your device (CPU/WASM).
3. Search combines BM25 and dense retrieval, fuses the results with RRF, reranks them, and sends up to 8 passages (within char caps) to the model.
4. A Cloudflare Worker sends the question and the best passages to a language model (Groq).
5. The browser checks each claim: is the quote in a cited passage, do the numbers (including scale, currency, and sign) appear there, and is a table value under the right column?

## Privacy

The PDF file is not uploaded. Your question and the matching passages are sent to the language model, so don't use documents containing personal or confidential information. Model weights are downloaded from Hugging Face on first use (pinned to 40-character commit SHAs).

## Run it locally

You need Node.js 22.19 or later and a Groq API key.

```bash
git clone https://github.com/nikita170905/doc-lens.git
cd doc-lens
npm ci
npm run vendor
```

Create a `.dev.vars` file in the project folder. Never commit it.

```
GROQ_API_KEY=your-key
SESSION_SECRET=a-random-string-of-at-least-32-characters
IP_SALT=another-random-string
# Cloudflare's public Turnstile test keys, for local use only
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
```

Then start the app and open the address it prints.

```bash
npm run dev
```

## Tests

```bash
npm test                 # 249 unit tests
npm run smoke:browser    # needs a local Chrome
npm run smoke:evidence
```

## Evaluation

Gold set validation (`node eval/validate-gold.mjs`): **83 passed, 0 failed** (87 main records: 43 `dev` answerable, 29 `test` answerable, 15 unanswerable [9 `dev`, 6 `test`]). Six OCR-dependent questions are separated in `eval/gold-ocr/` and are not counted below.

### Development split (43 answerable, cross-corpus, section ON, 0 unreachable)

| Configuration | Hits in top 5 | Recall@5 | MRR |
|---|---:|---:|---:|
| BM25 | 36 / 43 | 0.837 | 0.757 |
| Dense | 32 / 43 | 0.744 | 0.585 |
| Hybrid | 36 / 43 | 0.837 | 0.700 |
| Hybrid + rerank | 35 / 43 | 0.814 | 0.729 |

With per-doc retrieval and app limits (`RETRIEVAL.top = 8`, `maxContextChars = 1500`, `maxTotalContextChars = 9000`), `dev` hits reached **38 / 43** (vs 35 / 43 at 5 passages).

**Unanswerable refusal check (`dev` only, `n = 9`, `openai/gpt-oss-20b`, `top = 8`, `minRerankScore = -4`):** rerank gate caught **2 / 9**, LLM abstained **9 / 9** (`claims = 0`, `dropped = 0`), combined **9 / 9**.

### Frozen test split — single run (`hybrid-rerank`, `--per-doc`, section ON, 0 unreachable)

| Split | n | Recall@1 | Recall@3 | Recall@5 | MRR | nDCG@5 | Hits@5 | Hits@8 (raw / app limits) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `test` | 29 | 0.793 | 0.862 | **0.862** | 0.845 | 0.851 | 25 / 29 | **25 / 29** / **25 / 29** |

Per-document `test` Recall@5: `bert-2019` `1.000`, `dpr-2020` `1.000`, `oriental-health-policy` `1.000`, `enggmanual` `1.000`, `rbi` `1.000`, `apple-10k` `0.636`. On the 6 unanswerable `test` items, the rerank gate (`minRerankScore = -4`) alone caught **2 / 6**; Groq refusal was **not** run on `test` (the 9/9 refusal result is `dev` only).

Read these with care:

- The evaluation set is small and confidence intervals overlap (`test` Recall@5 95% CI: `[0.724, 0.966]`).
- Retrieval metrics measure whether the right passage was retrieved, not whether the final generated answer is correct.
- Full results, section ON/OFF ablation, and per-item logs are in [`eval/RESULTS.md`](eval/RESULTS.md).
- The RBI copy used is stamped "Withdrawn", so it is historical test material only.

Run it with:

```bash
node eval/validate-gold.mjs
node eval/run.mjs --config hybrid-rerank --split dev --per-doc
node eval/run.mjs --config hybrid-rerank --split dev --no-section
node eval/check-refusals.mjs
node eval/run.mjs --config hybrid-rerank --split test --per-doc
```

Most evaluation PDFs are not included because of redistribution terms. Sources are listed in [`eval/corpus/MANIFEST.md`](eval/corpus/MANIFEST.md). Add them to `eval/corpus/` to reproduce the numbers.

## Known limitations

- "Supported" means the quote and numbers were found. There is no entailment model in v1, so it does not prove the claim's meaning follows from the quote.
- Unsigned claim wording (e.g., `"Net income was 1,200."`) can still pass against bracketed accounting negatives (`"(1,200)"`) without entailment checking.
- Dense financial tables (`apple-10k.pdf`, especially `apple-10k-phase2.jsonl` at `0.000` test recall) remain the hardest retrieval case.
- Scanned PDFs are not supported (no OCR). Text layers with broken spacing and rotated pages also fail.
- Section paths can still be noisy, and text-only numbered tables may lose column names.
- Some correct claims are marked only partly supported.
- Indexing and answering can be slow, as models run on CPU WASM in a single Web Worker.
- Abstention combines a `minRerankScore = -4` gate (catches 2/9 `dev`, 2/6 `test` unanswerables alone) with LLM refusal (9/9 on `dev`, not measured on `test`).

## Project layout

| Folder | Contents |
|---|---|
| `public/` | Browser app |
| `worker/` | API gateway: sessions, rate limits, model calls |
| `eval/` | Gold questions, metrics, refusal check, and results |
| `test/` | Unit tests |
| `scripts/` | Vendoring, smoke tests and debugging tools |
