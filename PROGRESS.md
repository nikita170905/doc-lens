# DocLens progress

Update only by ticking verified steps. Format per step: `- [ ] 0.1 Title. verify: <check>. Result: <one line + command>`

## Current stage
Stage: 3b (headings) and 3c (table cells) and two-column reading are implemented and unit-tested in the assistant's sandbox (148 tests). NOT yet verified by the owner on the real Apple and policy PDFs, nor on the dev split. See Stage 3b and 3c below.

## Assumptions
(none)

## Plan
See HANDOFF.md section 11. Legend: `[x]` verified, `[ ]` not done, `[-]` superseded (not done, no longer needed).

## Decisions
(none)

## Questions for human
(none)

## Noticed, not changed
(none)

## Stage checklists
### Stage 0 — Baseline and repair
- [x] 0.1 Rename the old project name to DocLens/doclens in the requested package, Worker, frontend, and documentation files. Verify: case-insensitive search found no old-name hits; `git diff --stat` could not run because this workspace has no `.git` directory.
- [x] 0.2 Confirm ignore coverage. Verify: `.gitignore` contains every requested entry; `.dev.vars` and PDFs could not be checked by `git status` because this workspace has no `.git` directory.
- [x] 0.3 Fix PDF.js dependency and vendoring. Verify: `npm ls pdfjs-dist` reports 6.5.438, outside the advisory range, and `npm test` passes 31/31.
- [x] 0.4 Fix Transformers.js dependency and vendoring. Verify: `npm run vendor` succeeds, `npm test` passes 31/31, and `npm audit --omit=dev` reports 0 vulnerabilities.
- [x] 0.5 Self-host the Spectral and Schibsted Grotesk Latin fonts. Verify: the three `.woff2` files exist and their names match the stylesheet URLs.
- [x] 0.6 Add an original SVG favicon and icon link. Verify: `public/favicon.svg` exists and `public/index.html` links it.
- [x] 0.7 Pin both Hugging Face model revisions. Verify: both revisions are 40-character hex strings matching the API `sha` values.
- [x] 0.8 Add the local-development status line to README.md, SECURITY.md, and PRD.md.
- [x] 0.9 Run final test and audit checks. Verify: `npm test` passed 31/31 and `npm audit --omit=dev` reported 0 vulnerabilities.

### Stage 0b — Fix local asset size and remote AI binding
- [x] 0b.1 Confirm the installed Transformers.js option for forcing CPU/WASM. Verify: exact installed type/docs file and line identify `device: "wasm"`; if unavailable, stop.
- [x] 0b.2 Force WASM for the embedding pipeline and reranker model. Verify: `node --check public/js/embed.js`.
- [x] 0b.3 Remove JSEP ONNX assets and vendor only the normal WASM runtime. Verify: `npm run vendor`; recursively list public/vendor with byte sizes and confirm every file is under 26,214,400 bytes.
- [x] 0b.4 Disable the Wrangler AI binding while preserving Groq-only operation. Verify: read [worker/llm.js](C:/Users/Nikita%20Rai/Downloads/footnote-project/project/worker/llm.js) and [worker/handlers.js](C:/Users/Nikita%20Rai/Downloads/footnote-project/project/worker/handlers.js) and confirm both tolerate undefined `env.AI`.
- [x] 0b.5 Add `test/assets.test.js` with a public/ asset-size guard. Verify: test passes normally, fails with a temporary 26,214,401-byte file, and passes after deleting it.
- [x] 0b.6 Run final verification. Verify: full `npm test` passed 32/32 and `npm audit --omit=dev` reported 0 vulnerabilities.

### Stage 1 — PDF text extraction tooling
- [x] 1.0 Ignore backup directories. Verify: `.gitignore` contains `.backup/`.
- [x] 1.1 Extract PDF.js item mapping into `public/js/core/pdftext.js` and use it from `public/js/ingest.js`. Verify: new test failed with missing module, then passed after wiring; `npm test` passed 33/33.
- [x] 1.2 Add `scripts/inspect-pdf.mjs` using the installed pdfjs-dist Node build and pure layout functions. Verify: `node --check scripts/inspect-pdf.mjs` passed.
- [x] 1.2b Check pdfjs-dist engines against Node v22.14.0 before running Node tooling. Verify: package engines `node >=22.13.0 || >=24` allow Node v22.14.0.
- [x] 1.3 Create evaluation corpus documentation. Verify: `eval/corpus/README.md` and `eval/corpus/MANIFEST.md` exist.
- [x] 1.4 Run the final test suite. Verify: `npm test` passed 33/33; inspector ran because `eval/corpus/test-bank-terms.pdf` exists.

### Stage 1c — Groq reasoning model parameters
- [x] 1c.1 Add two fake-fetch request-body tests for GPT-OSS reasoning and non-reasoning models. Verify: both tests fail before implementation.
- [x] 1c.2 Update Groq request parameters while preserving Workers AI limits and timeout. Verify: both new tests pass.
- [x] 1c.3 Update the existing full-flow test's completion-token assertion only. Verify: it checks `max_completion_tokens <= 1500`.
- [x] 1c.4 Add provider-failure status logging without sensitive content. Verify: unchanged hygiene test passes.
- [x] 1c.5 Run final checks. Verify: full `npm test` passed 35/35 and `npm audit --omit=dev` reported 0 vulnerabilities.

### Stage 1d — PDF standard font data
- [x] 1d.0 Verify existing table-row indexText values contain no incorrect 2004 text.
- [x] 1d.1 Locate pdfjs-dist standard fonts and record exact path, file count, and byte total.
- [x] 1d.2 Vendor standard fonts under `public/vendor/pdfjs/standard_fonts/`. Verify: `npm run vendor`, list copied files, and `npm test` passes 35/35.
- [x] 1d.3 Configure browser PDF loading with `standardFontDataUrl` and confirm parameter semantics from installed PDF.js types/docs.
- [x] 1d.4 Configure Node PDF inspection with standard font data and confirm file path semantics from installed PDF.js types/docs.
- [x] 1d.5 Re-run the test-bank inspector. Verify: no warning, counts remain `table_row=2, text=4`, and JSON table indexText values are unchanged.
- [x] 1d.6 Run final verification. Verify: full `npm test` passed 35/35 and `npm audit --omit=dev` reported 0 vulnerabilities.

### Stage 2 — Gold set and offline retrieval evaluation
- [x] 2.1 Create gold schema and seven-item test-bank JSONL. Verify: files exist and JSONL contains exactly seven specified items.
- [x] 2.2 Create validator with normalized page quote checks. Verify: both syntax checks pass, validator reports six TO_FILL failures and skips the unanswerable item, and quote-matching unit test passes.
- [x] 2.3 Create Node retrieval runner for four configs and two splits. Verify: `node --check eval/run.mjs` passes; runner was not executed.
- [x] 2.4 Add hit-rule and Markdown table unit tests. Verify: tests failed before modules existed, then passed after implementation.
- [x] 2.5 Run final tests and gold validation. Verify: `npm test` passed 38/38; validator ran because the test-bank PDF exists.

### Stage 2b [browser] — Browser model-loading fix
- [x] 2b.0 Remove only duplicate unticked Stage 1 and Stage 2 checklist blocks and set Current stage. Verify: ticked blocks remain and duplicates are gone; Current stage is 2b.
- [x] 2b.1 Inspect installed and vendored Transformers.js bundles read-only. Verify: report targeted minified snippet, dist inventory, package fields, and browser README excerpt.
- [x] 2b.2 Add bare-import guard test before changing vendoring. Verify: `node --test test/vendor.test.js` fails and names the offending files and specifiers.
- [-] 2b.3 If a suitable browser bundle without bare imports exists, vendor that artifact and required runtime files. Verify: blocked because its required asyncify WASM exceeds the asset limit; no vendor changes made. (superseded: browser model loading was fixed in Stage 2e)
- [-] 2b.4 If fixed, verify runtime ONNX filenames and `wasmPaths` against the selected artifact. (superseded: browser model loading was fixed in Stage 2e)
- [-] 2b.5 If fixed, run final checks. Verify: full `npm test` passes and `npm audit --omit=dev` reports fully. (superseded: browser model loading was fixed in Stage 2e)

### Stage 2c [browser] — Browser model loading, take 2
- [x] 2c.0 Confirm the guard test location. Verify: `dir test` shows `vendor.test.js` under `test/`.
- [x] 2c.1 Inspect Node-only dynamic import context and make the guard precise with exported detector unit tests. Verify: context confirms a Node-only branch; four inline detector cases pass.
- [x] 2c.2 Vendor the installed `transformers.min.js` bundle. Verify: `npm run vendor` succeeds, guard passes, and the bundle is 587,917 bytes.
- [x] 2c.3 Inspect the selected bundle's ONNX runtime filenames and installed runtime assets. Verify: report relevant code contexts, runtime version, and matching WASM sizes.
- [-] 2c.4 Confirm the runtime requests only already-vendored under-limit assets. Verify: STOP; the default WASM runtime requires an asyncify binary larger than the fixed limit. (superseded: browser model loading was fixed in Stage 2e)
- [-] 2c.5 Run final checks. Verify: not run because 2c.4 requires stopping. (superseded: browser model loading was fixed in Stage 2e)

### Stage 2d [browser] — Browser model loading with real-browser test
- [x] 2d.1 Add the static-server Puppeteer smoke test and npm script. Verify: syntax check passed; smoke run captured the expected asyncify 404 and model-loading message.
- [x] 2d.2 Add helper unit tests only if a content-type helper is extracted. Verify: skipped; content-type lookup remains local to the smoke script.
- [x] 2d.3 Inspect installed Transformers.js and ONNX Runtime `wasmPaths` handling. Verify: type declarations and bundle code support per-file `mjs`/`wasm` URL overrides; plain and JSPI pairs exist under the size limit.
- [-] 2d.4 Try supported candidates in order, never exceeding three. Verify: STOP after Candidates 1 and 2 fail with CSP-blocked `blob:` imports; Candidate 3's matching asyncify WASM exceeds the limit. (superseded: browser model loading was fixed in Stage 2e)
- [-] 2d.5 For a passing candidate, preserve WASM/device settings and add the explanatory comment. Verify: vendor and asset-size tests pass. (superseded: browser model loading was fixed in Stage 2e)
- [-] 2d.6 Run final tests, production audit, and one final browser smoke test. Verify: record full outputs and complete JSON summary. (superseded: browser model loading was fixed in Stage 2e)

### Stage 2e [browser] — Browser model loading, blob CSP block
- [x] 2e.1 Inspect cache and WASM loading code in installed bundles/types. Verify: `useWasmCache` is documented as true when cache is available; `loadWasmFactory` returns the original URL when caching is disabled, confirming direct imports.
- [x] 2e.2 Try Candidate A with cache disabled and the plain runtime pair. Verify: `npm run vendor` succeeded and browser smoke passed with `ok: true`.
- [x] 2e.3 If A fails, try Candidate B with the JSPI pair. Verify: skipped because Candidate A passed.
- [x] 2e.4 If A and B fail, try Candidate C only if types prove direct WASM bytes are supported and the compressed asset fits. Verify: skipped because Candidate A passed.
- [x] 2e.5 For a passing candidate, document the configuration and run vendor/assets tests. Verify: import guard passed 5/5; asset-size test passed 1/1.
- [x] 2e.6 Run full tests, production audit, and final browser smoke. Verify: `npm test` passed 43/43; audit reported 0 vulnerabilities; final smoke returned `ok: true`, embed dimension 384, ordered scores, and empty errors/violations.
- [x] 2e.7 Only after 2e.6 passes, remove the unsupported `interest-cohort` policy token. Verify: `npm run headers` succeeded and `npm test` passed 43/43.

### Stage 2f [browser] — Source-panel browser bugs
- [x] 2f.1 Log source-render errors by name and message only. Verify: `npm test` passed 43/43.
- [x] 2f.2 Add the intercepted-request evidence smoke test, sharing static server/Chrome helpers. Verify: `npm run smoke:browser` returned `ok: true`; initial `npm run smoke:evidence` reproduced `viewport.convertToViewportRectangle is not a function`, zero highlights, and the fallback message.
- [x] 2f.3 Fix quote matching, PDF.js viewport conversion, canvas text line-height, and ruled-line placement. Verify: the quote test failed before the fix; installed PDF.js types document `convertToViewportPoint`; `npm test` and evidence smoke were rerun after each fix; the final smoke returned `ok: true`.
- [x] 2f.4 Run final tests, audit, browser smoke, and evidence smoke. Verify: `npm test` passed 44/44 including unchanged hygiene tests; `npm audit --omit=dev` reported 0 vulnerabilities; both browser smoke summaries returned `ok: true`.

### Stage 2g — Generic table columns
- [x] 2g.1 Detect generic table headers. Verify: synthetic plan-word, period, existing year, prose, and two-cell cases fail first and then pass with existing layout tests unchanged. Result: first full suite showed the new generic header case failing; subsequent `npm test` passed all layout tests.
- [x] 2g.2 Keep table metadata on chunks. Verify: test fails first; each table_row chunk includes aligned header cells and row cells, while existing chunk fields remain unchanged. Result: initial test failed with missing table metadata; `npm test` passed for populated, aligned, and empty headers.
- [x] 2g.3 Check table claims against columns. Verify: synthetic year, quarter, and plan-word tables cover correct/wrong/no heading, absent value, empty header, and two-column outcomes; period-like helper has tests. Result: `npm test` passed all synthetic cases, including right-aligned headers and fiscal/quarter/year helper cases.
- [x] 2g.4 Wire column checks into assessment. Verify: synthetic-table assessClaim tests show wrong_column as unsupported and no_column as partial; existing assessment tests pass unchanged. Result: new assessment test first returned supported for a wrong-column claim; after wiring, `npm test` passed.
- [x] 2g.5 Send headings in model contexts. Verify: synthetic context test checks heading line followed by chunk text and table metadata carried to assessment; existing text contexts and caps remain intact. Result: context test first lacked the heading line; subsequent `npm test` passed and evidence smoke captured the two-line passage.
- [x] 2g.6 Add generic table prompt rules. Verify: prompt test finds "same position" and the single-JSON-object requirement; existing prompt tests pass unchanged. Result: new prompt test failed on missing table rule first; `npm test` passed after adding both rules.
- [x] 2g.7 Add fixture-string guard. Verify: new test scans product JS/MJS under public/ (excluding vendor) and worker/, passes, and hygiene test remains unchanged. Result: fixture-string guard passed in `npm test`; `test/hygiene.test.js` was not edited.
- [x] 2g.8 Measure and fix highlight vertical extent. Verify: inspector output reports PDF.js item transform/dimensions, line font size/bbox, viewport rectangle/canvas size; pure geometry test passes and explains the lower-only highlight. Result: pre-fix evidence measured transform `[10,0,0,10,75.3622,626.5276]`, item `78.35×10`, line fontSize `10`, bbox `[75.3622,626.5276,498.9824,636.5276]`, and old viewport box height `6.854px` on a `408×577` canvas; baseline-only anchoring omitted below-baseline glyph area. Pure geometry test passed with the `0.2×`/`0.85×` extent.
- [x] 2g.9 Extend offline browser evidence scenarios. Verify: pre-fix run is captured; final run reports each requested status, heading context, CSS highlight ratio, no console/CSP errors, and skips generic-table PDF only if absent. Result: pre-fix `npm run smoke:evidence` returned `ok:false` with approximate highlight; final run returned `ok:true`, all three statuses matched, context was two lines, highlight ratio was `1.049`, and the optional PDF was absent.
- [x] 2g.10 Run final verification and save screenshot. Verify: `npm test`, `npm audit --omit=dev`, `npm run smoke:browser`, and `npm run smoke:evidence` outputs are recorded in full, with complete raw JSON and `eval/out/evidence.png` present. Result: `npm test` passed 56/56; audit found 0 vulnerabilities; both smoke commands returned `ok:true`; screenshot exists at 24,586 bytes.

### Stage 2h — Whole-token table heading matches
- [x] 2h.1 Add synthetic column-check regression tests. Verify: pre-fix `npm test` failed on the Plus/provides false alarm and Q10 status; other P cases were already correct, so their expected statuses were retained and token-match assertions were added. Existing suite otherwise passed.
- [x] 2h.2 Diagnose the false alarm. Verify: diagnostic printed heading, match, position, and distance before product edits. Result: Plus at 4 (distance 14); Pro inside “provides” at 14 (distance 5); 200 at 22. The substring hypothesis is confirmed: Pro’s nearer false match caused `wrong_column`.
- [x] 2h.3 Fix heading matching generically. Verify: exported `findHeadingMentions` uses existing normalization and Unicode letter/digit boundaries; `checkTableClaim` uses it and Q10 is not interpreted as Q1. Result: final `npm test` passed 69/69; `verify.js` delegates table checks without separate heading matching.
- [x] 2h.4 Audit substring searches read-only first. Verify: `rg` search covered public/js; `table.js` heading substring matching was the only risky heading lookup and is now bounded. Source-quote matches, numeric-position lookup, array membership, id ranking, and punctuation checks are fine.
- [x] 2h.5 Extend optional generic-table browser evidence. Verify: `test-generic-tables.pdf` exists; all four prior plan/quarter cases and Plus/Pro scenarios ran, all expected statuses matched, and JSON reported no skipped scenarios.
- [x] 2h.6 Run final verification. Verify: `npm test` passed 69/69; `npm audit --omit=dev` reported 0 vulnerabilities; both browser smokes returned `ok: true`; evidence JSON had no console errors or CSP violations and included the fresh screenshot path.

### Stage 2b [evaluator] — Evaluator generalisation
- [x] 2b.1 Document optional expected answers and evidence page/quote constraints. verify: schema documents the optional string field, physical 1-based PDF page numbering, and single-line-or-chunk quotes; validator ignores `expected`; `node --check` passes. Result: documented and accepted without special handling; `node --check eval/validate-gold.mjs` passed.
- [x] 2b.2 Load all gold JSONL files and their referenced corpus PDFs. verify: validation and evaluation report results grouped by gold file; `node --check` passes. Result: both scripts enumerate sorted `*.jsonl` files and report gold-file results; `node --check eval/validate-gold.mjs` and `node --check eval/run.mjs` passed.
- [x] 2b.3 Scope retrieval hits to the cited document. verify: regression test fails before the fix for a different document with the same page and quote, then passes after. Result: `node --test test/eval.test.js` failed before the fix on the mismatched document; `npm test` passed after the fix.
- [x] 2b.4 Add optional document filtering and grouped metrics. verify: `--doc <name>` filters gold items and output reports per-document and overall metrics. Result: code review confirms exact filename filtering and overall/by-document/by-gold-file summaries; `node --check eval/run.mjs` passed; evaluator intentionally not executed.
- [x] 2b.5 Run tests only. verify: `npm test` passes and `eval/run.mjs` is not run. Result: `npm test` passed 70/70; evaluator not run.

### Stage 2c [evaluator] — Evaluator runs under Node
- [x] 2c.1 Report embedding and reranker model calls and device settings before editing. verify: exact source lines are quoted. Result: before editing, reported evaluator calls at lines 115 and 132 (`dtype: "q8"`, `device: "wasm"`) and tokenizer at line 131; app uses the same IDs, revisions, q8 dtype, and wasm device in `public/js/config.js` and `public/js/embed.js`.
- [x] 2c.2 Set evaluator model calls to CPU via one constant and print device/dtype once at startup. verify: `node --check eval/run.mjs`. Result: added `DEVICE = "cpu"`, applied it to embedding and reranker model calls, and logged `device`/`dtype=q8` once; `node --check eval/run.mjs` passed.
- [x] 2c.3 Do not run `eval/run.mjs`; report any CPU dtype concern instead of changing dtype. Result: evaluator was not run and both q8 dtype settings were retained; CPU runtime compatibility remains unverified.
- [x] 2c.4 Run tests only. verify: `npm test` passes. Result: `npm test` passed 70/70.

### Stage 2d [evaluator] — Diagnose zero hits
- [x] 2d.1 Add `--debug` output for each answerable item and its top-five retrieved chunks. verify: `node --check eval/run.mjs`. Result: syntax check passed; output includes item details, exact stored doc value, text previews, and doc/page/quote booleans.
- [x] 2d.2 In debug mode, list all index chunks containing each normalized quote or print the exact no-match message. verify: `node --check eval/run.mjs`. Result: syntax check passed; debug path scans all chunks and emits `NO CHUNK CONTAINS THE QUOTE` when no normalized match exists.
- [x] 2d.3 Print answerable item counts by split and explain N/A using the exact metric condition. verify: source condition is quoted. Result: logs counts per loaded split and the exact `recallAtK` and `bootstrapCI` null conditions from `eval/metrics.js`.
- [x] 2d.4 Run tests only. verify: `npm test` passes and `eval/run.mjs` is not run. Result: `npm test` passed 70/70; evaluator not run.

### Stage 2e [evaluator] — Fix empty relevance sets
- [x] 2e.1 Quote the relevance-list and debug-boolean code; explain their mismatch in two sentences. verify: exact code lines and two-sentence explanation are reported before the fix. Result: quoted `run.mjs:93-95`, `eval-core.js:3-5`, and `run.mjs:109-111`; explained that metric passed nested `item.gold` while `doc` is top-level, unlike debug.
- [x] 2e.2 Add the rank-1/rank-2 relevant-list regression first. verify: it fails before the fix and demonstrates expected MRR values. Result: pre-fix `node --test test/eval.test.js` failed because the relevant list was empty; test asserts nonempty results and MRR 1 / 0.5.
- [x] 2e.3 Use one shared hit-details function for debug and metric relevance. verify: regression passes with the same doc/page/normalized-quote rule. Result: `checkHit` now drives debug flags and `relevantChunkIds`; targeted test passed.
- [x] 2e.4 Print top-five hit counts after each config table. verify: `node --check eval/run.mjs`. Result: added `Items with a hit in top 5: X of Y`; `node --check eval/run.mjs` passed.
- [x] 2e.5 Run tests only. verify: `npm test` passes; `eval/run.mjs` is not run. Result: `npm test` passed 71/71; evaluator not run.

### Stage 2f [evaluator] — Honest recall for unreachable items
- [x] 2f.1 Add failing empty-relevance recall and unreachable-item helper tests. verify: both fail before the implementation. Result: `node --test test/eval.test.js` showed `null !== 0` and the missing unreachable helper.
- [x] 2f.2 Score empty-relevance answerable items as zero; keep `metrics.js` unchanged and use the same answerable item set for Recall, MRR, and nDCG. verify: focused tests pass and all metric sample sizes match. Result: `recallForItem` substitutes zero only for an empty relevant list; Recall, MRR, and nDCG each map all answerable records; tests confirm `recallAtK` itself still returns null for empty lists.
- [x] 2f.3 Print unreachable IDs and retain the top-five hit count. verify: `node --check eval/run.mjs`. Result: added the full-index unreachable ID line, the existing top-five hit line, and one `n=` line after the overall table; syntax check passed.
- [x] 2f.4 Run tests only. verify: `npm test` passes; `eval/run.mjs` is not run. Result: `npm test` passed 73/73; evaluator not run.

### Stage 3a — Page boundaries and running headers/footers
- [x] 3a.1 Baseline: the human's earlier dev-split numbers are recorded in eval/RESULTS.md (not re-run).
- [x] 3a.2 Tests first (new file test/page-boundary.test.js, synthetic fixtures only). verify: failing before the fix. Result: 5 of 9 failed before implementing (the 4 that passed are keep-guards); after the edge-rank revision there are 11 tests.
- [x] 3a.3 Implement in buildChunks (public/js/core/layout.js): flush on page change; remove running headers/footers (first/last 3 lines of a page, same text with digits ignored, same edge, same distance from the edge within 1 line, on at least 3 pages and 30% of pages); headings, table rows and table headers are never removed; classify the cleaned sequence. verify: `node --test test/page-boundary.test.js` passes 11/11; six mutants were each caught by at least one test.
- [x] 3a.4 `npm test`. Result (human's run): 84 of 84 pass, including test/eval.test.js.
- [x] 3a.5 inspect-pdf.mjs prints chunks spanning more than one page, removed header/footer lines and the top 5 patterns with edge and page count. Result (human's run with real pdf.js): Apple 0 spanning, 58 removed (one pattern, 58 pages); insurance policy 0 spanning, 58 removed (two patterns, 29 pages each); scan 0 lines; bank sample 0.
- [x] 3a.6 Real after: the four configs re-run on the dev split (human's run). Result: unreachable none (was aapl-8, ohp-13); hits in top 5 dense 10 to 14, bm25 12 to 13, hybrid 12 to 13, hybrid-rerank 11 to 13; no config worse. Tables in eval/RESULTS.md.
- [x] 3a.7 Final verification (human's run): `npm run smoke:browser` ok:true; `npm run smoke:evidence` ok:true (9 scenarios, none skipped, highlight height ratio 1.05); `npm audit --omit=dev` found 0 vulnerabilities.

Deviation from the prompt: the position rule "same height within 2 x font size" was replaced by "same edge and same distance from that edge (within 1 line)", because Apple's footer height changes on every page and the height rule removed none of it.

### Housekeeping after Stage 3a (not a stage)
- [x] `.github/copilot-instructions.md`: removed the permission to run `git add -A` and `git restore .` (the second could discard the owner's uncommitted work); agents now run no git command; added the Backup rule, "no invented command-line flags" and "keep each file's line endings".
- [x] `eval/corpus/MANIFEST.md`: all six PDFs listed with page counts read from the files; dates and links the owner has not written down are marked "not recorded".
- [x] `README.md`: test count 31 to 84; the "tested / not run" section and the Evaluation paragraph now match reality; no result numbers added.

### Stage 3b — Headings from font identity and generic numbering
Assumptions: heading constants (HEADING_MAX_CHARS 100, FONT_MIN_SIZE_RATIO 0.95, FONT_SIGNAL_MAX_SHARE 0.3, HEADING_STYLE_MIN_PAGES 2) are provisional and were chosen without the real Apple or policy PDFs. A heading style found on only one page (a cover) is ignored for the section path only when another heading style spans at least two pages, so single-title documents behave as before.
- [x] 3b.1 Installed fields verified (pdfjs-dist 6.5.438, sandbox): TextItem has str, dir, transform, width, height, fontName; TextStyle has ascent, descent, vertical, fontFamily; no bold or italic flag on text items; page.commonObjs was empty after getTextContent on a generated PDF. So the signal is "font id differs from the body font", not "is bold". Owner's install not yet checked.
- [x] 3b.2 Baseline (sandbox): npm test 84 of 84; inspector on the 3 PDFs present in eval/corpus saved to eval/out/before-3b/. NOT done: dev-split eval before (needs Apple, policy PDFs and models; not available in the sandbox).
- [x] 3b.3 Tests first: test/headings.test.js. verify: 9 of 15 failed before the fix (6 passed as guards); red output in eval/out/before-3b/headings-red.txt. Three tests (T12 to T14) were added after mutation checks showed gaps.
- [x] 3b.4 Mapper (public/js/core/pdftext.js) keeps pdf.js fontName as `font` only when present; finishLine carries `font` only when all items of a line share it. The five callers are unchanged. verify: mapper tests pass; test/layout.test.js passes unchanged.
- [x] 3b.5 classifyLines: font signal, multi-level numbering signal, `headingBy`; buildChunks: level model (size rank, font, numbering depth) and one-off style rule. verify: `npm test` 102 of 102 (84 existing + 18 new), hygiene and generality tests unchanged.
- [x] 3b.6 scripts/inspect-pdf.mjs reports heading count, section statistics, font statistics, first 40 headings with signal. Synthetic stand-in PDF (not a real document): before 1 section on 100% of chunks, after 10 sections, top share 9.8%, table_row count 30 unchanged.
- [x] 3b.7 Mutation checks: 15 of 16 killed; M14 (body font unknown) is an equivalent mutant because the mixed-font share guard already disables the signal.
- [ ] 3b.8 Real PDFs: run scripts/inspect-pdf.mjs on apple-10k.pdf and oriental-health-policy.pdf (before and after) and judge the headings by eye. Not run.
- [ ] 3b.9 Dev split, four configs, before and after (hits in top 5 must be at least 14, 13, 13, 13). Not run.
- [ ] 3b.10 `npm run smoke:browser`, `npm run smoke:evidence` (no Chrome in the sandbox; not run). `npm audit --omit=dev`: 0 vulnerabilities (sandbox run).
- [x] 3b.11 Owner run on the real Apple filing (first version): font signal found real headings, but cover lines (two lines per big style) still prefixed most chunks. Fix: a style must appear on at least 2 pages (tests T6b, T6c). New helper eval/compare-debug.mjs lists changed question ids between two --debug runs. Real Apple and policy output after this fix: not yet seen.
- [x] 3b.12 Owner's first real run (code of 3b.5 only) failed the dev gate: hits in top 5 were 13, 12, 13, 12 (dense, bm25, hybrid, hybrid-rerank) against 14, 13, 13, 13; ohp-1 became unreachable (its sentence is a numbered clause that was swallowed as a heading); ohp-13 fell out of bm25 and hybrid-rerank. Causes found in the inspector output: (a) heading lines were removed from chunk text; (b) a wrapped sentence starting with a number became a heading and stayed the section for 42.6% of policy chunks; (c) the mixed-font guard counted lines, so short heading lines switched the font signal off on the policy; (d) cover lines still prefixed Apple chunks (fixed by the 2-page rule, 3b.11).
- [x] 3b.13 Fixes: font and number headings keep their text in the chunk; a numbered line must be title-like (capital words or an ALL-CAPS label before a colon); the cap applies to the label of a run-in clause; the font guard counts characters (0.4); crowded pages demote font headings only. inspect-pdf.mjs now prints the font profile and the pages read as two columns. Mutation checks: headings 21 of 22 killed (M14 equivalent).
### Stage 3c - Table cells and column reading
- [x] 3c.1 A currency symbol far from its number joins it ("$ 210.43"); % and ) attach to the number before them. verify: test/table-cells.test.js (12 tests), 6 of 6 mutants killed.
- [x] 3c.2 Header detection for date-style and repeated labels already worked (tests C8, C9, C10, C11 guard it); no code change.
- [x] 3c.3 Two-column pages are read left column, then right column, with full-width rows kept in place (test/columns.test.js, 17 tests, 11 of 11 mutants killed). Thresholds are provisional and unverified on real two-column PDFs.
- [ ] 3c.4 Owner: run inspect-pdf on Apple and the policy again and read "Table rows", "Pages read as two columns", the heading list and the top section shares; run the four dev configs; compare with 14, 13, 13, 13.
- [ ] 3c.5 Not handled: rotated pages (not verified), three or more columns, scanned pages (OCR is out of scope), bold run-in labels that are not numbered.
- [x] 3b.14 Owner's second real run (eval/RESULTS.md, 'After Stage 3b and 3c'): dev gate passed (hits 14, 13, 13, 14; nothing unreachable). Policy still had a sentence fragment as a section prefix on about a third of its chunks; added rules: a font heading must not end with a full stop, must not be followed by a lowercase continuation when it has 4 or more words, and must not start in lowercase right after an unfinished line (tests T23 to T26; 6 of 6 mutants killed). Not yet measured on the real policy.
- [ ] 3b.15 Owner: re-run inspect-pdf on the policy and the four dev configs once more; the largest shared section prefix on the policy should fall well below a third of chunks and hits stay at least 14, 13, 13, 14.
- [ ] 3c.6 Known gap: 66 of 321 Apple table rows still have no header names (multi-line headers). Not fixed.
- [x] 3b.16 Owner's third real run (see eval/RESULTS.md, 'After the wrapped-fragment rule'): hits 13, 13, 13, 13 (strict gate 14, 13, 13, 13 not met: dense lost ohp-13, a one-word gold quote); MRR lower than Stage 3a for dense, hybrid, hybrid-rerank; nothing unreachable. Policy: fragment prefixes gone; largest shared path 32.8% (stale nesting under '6.14Sterility...'). Decision pending with the owner: accept and move on to the gold-set stage (recommended), or add one more heading rule.
### Stage 4 - Measure extraction directly (plan step 1)
- [x] 4.1 eval/extract-core.js (label parsing, heading precision and recall per signal, numbering-gap hint), tests in test/extract-eval.test.js (9 tests, 8 of 8 mutants killed). verify: npm test 161.
- [x] 4.2 scripts/export-candidates.mjs writes a Y/N/? checklist (detected headings plus 'missed?' lines); eval/extract-eval.mjs scores a checklist; inspect-pdf.mjs prints numbering gaps. Not yet run on the real Apple and policy PDFs.
- [x] 4.3 Assistant DRAFT labels for the first 40 detected headings of Apple and the policy in eval/extract/*.draft-labels.txt (labelled from inspector text only, not from the PDFs).
- [ ] 4.4 Owner: run the exporter with --labels on each PDF, replace the remaining ? with Y or N, check the draft lines, then run eval/extract-eval.mjs.
- [x] 4.5 Owner labelled Apple and the policy and scored them (eval/RESULTS.md, 'Extraction'). Findings: crowded-page guard removed 23 real Apple headings; 13 policy numbered titles missed; size signal wrong on every Apple cover line.
- [x] 4.6 Third PDF added: eval/corpus/RBI_Master_Direction.pdf (35 pages, red 'Withdrawn' stamp on every page). The stamp merged into body lines as size-28 'headings'. Fixes (tests in test/noise-and-numbers.test.js, 29 plus later additions; 24 of 24 new mutants killed): rotated minority text dropped, footnote markers dropped, crowded-page demotion limited to two-cell lines, single-level numbered titles, wrapped heading continuation, paragraph run of 4 lines before a lowercase continuation rejects a heading, table-row guard for numbered lines. Assistant labels for RBI in eval/extract/rbi-master-direction.labels.txt: precision 88.7%, recall 98.4%.
- [ ] 4.7 Owner: re-run eval/extract-eval.mjs on Apple and the policy (expect higher recall), then the four dev configs; hits must stay at least 14, 13, 13, 13 (strict) or be explained.
- [ ] 4.8 Known gaps: mixed-case wrapped titles are not merged (e.g. 'Conduct Directions, 2022'); a quoted phrase in another font inside a paragraph can still become a heading; numbered text tables (repeal list) are not recognised as tables; scanned pages and rotated pages are not handled.
- [x] 4.9 Owner re-scored (code v5): Apple precision 91.8% recall 100%; RBI 88.7% / 98.4%; policy recall 98.9% but precision 64.4% (36 list items on page 20 became headings). Dev hits 13, 14, 14, 13; nothing unreachable.
- [x] 4.10 v6: bare-number lines in a distinct font ('1 Stapedotomy') must look like a title (colon, all-caps label, all caps, or three or more title-case words); an all-caps numbered title such as '11.A. MULTIPLEPOLICIES' is accepted. 7 of 7 new mutants killed; 202 tests.
- [ ] 4.11 Owner: re-run extract-eval on the policy (expect the page-20 list items gone) and the four dev configs.
