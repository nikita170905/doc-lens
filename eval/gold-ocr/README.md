# Separate OCR / Difficult-Extraction Gold Set

This directory holds gold evaluation records whose source PDF text layers cannot be reliably matched by deterministic text extraction without OCR or dictionary-based word reconstruction.

Records in this directory are **intentionally excluded** from `eval/gold/` so that `eval/validate-gold.mjs` and `eval/run.mjs` measure main text-retrieval quality separately from OCR text-layer defects.

## Contents

- `nasa.jsonl` — 6 preserved records (`nasa-001` through `nasa-006`) for `eval/corpus/nasa.pdf` (physical pages 52, 53, 54, 58, 91, 93).
  - **Reason moved:** PDF.js `getTextContent({ disableCombineTextItems: true })` emits body lines from `nasa.pdf` as single `TextItem.str` strings containing identical ASCII `0x20` spaces both inside and between words (e.g., `"A n a s s e mb ly d r a w in g"`).
  - **Source PDF:** `eval/corpus/nasa.pdf` is retained in `eval/corpus/` as a difficult extraction test.
  - **Integrity:** All 6 records are preserved verbatim without edits.
