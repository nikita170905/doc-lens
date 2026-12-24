# DocLens

Ask questions about a long PDF and check every claim in the answer against the source.

Each claim is marked **Supported**, **Partly supported** or **Unsupported**, and links to the highlighted passage on the page.

**Status:** work in progress. Runs locally; not deployed.

## How it works

1. The browser reads the PDF with pdf.js and splits it into passages, keeping headings, page numbers and table rows.
2. Embedding and reranking models run in a Web Worker on your device.
3. Search combines BM25 and dense retrieval, fuses the results and reranks them.
4. A Cloudflare Worker sends the question and the best passages to a language model (Groq).
5. The browser checks each claim: is the quote in the cited passage, do the numbers appear there, and is a table value under the right column?

## Privacy

The PDF file is not uploaded. Your question and the matching passages are sent to the language model, so don't use documents containing personal or confidential information. Model weights are downloaded from Hugging Face on first use.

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
npm test                 # 226 unit tests
npm run smoke:browser    # needs a local Chrome
npm run smoke:evidence
```

## Evaluation

Retrieval on the development split, 43 answerable questions, section prefixes on, no unreachable items:

| Configuration | Hits in top 5 | Recall@5 | MRR |
|---|---:|---:|---:|
| BM25 | 36 / 43 | 0.837 | 0.757 |
| Dense | 32 / 43 | 0.744 | 0.585 |
| Hybrid | 36 / 43 | 0.837 | 0.700 |
| Hybrid + rerank | 35 / 43 | 0.814 | 0.729 |

Read these with care:

- The set is small and the confidence intervals overlap, so no configuration is shown to be best.
- These measure whether the right passage is retrieved, not whether the final answer is correct.
- The test split has not been used for final results.
- Six questions on a PDF with a poor OCR text layer are kept in `eval/gold-ocr/` and are not counted above.
- The RBI copy used is stamped "Withdrawn", so it is historical test material only.

Run it with:

```bash
node eval/validate-gold.mjs
node eval/run.mjs --config hybrid-rerank --split dev
node eval/run.mjs --config hybrid-rerank --split dev --no-section
```

Most evaluation PDFs are not included because of redistribution terms. Sources are listed in [`eval/corpus/MANIFEST.md`](eval/corpus/MANIFEST.md). Add them to `eval/corpus/` to reproduce the numbers.

## Known limitations

- "Supported" means the quote and numbers were found. It does not prove the claim's meaning follows from them.
- Scanned PDFs are not supported (no OCR). Text layers with broken spacing also fail.
- Section paths can be wrong, and wrapped headings can be cut off.
- Complex tables, including text-only tables, may lose column names.
- Numeric checks do not yet compare sign or currency, or fully handle lakh and crore.
- Some correct claims are marked only partly supported.
- Quote highlighting searches only the first cited passage.
- Indexing and answering can be slow, as models run on one CPU thread.
- The threshold for saying "not found" has not been calibrated.

## Project layout

| Folder | Contents |
|---|---|
| `public/` | Browser app |
| `worker/` | API gateway: sessions, rate limits, model calls |
| `eval/` | Gold questions, metrics and results |
| `test/` | Unit tests |
| `scripts/` | Vendoring, smoke tests and debugging tools |

## Licence

No licence has been added yet.
