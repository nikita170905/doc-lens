# Evaluation results

Rules for this file: the dev split is the only split used to choose changes. The test split is run once
at the very end. With 16 dev items, one item is 0.0625 of recall, so differences of one or two items are
noise. Do not copy any number from here into the README.

## Baseline before Stage 3a

From the human's own earlier runs (dev split, n = 16 answerable items; model settings device=cpu, dtype=q8).

| Config | Recall@1 | Recall@3 | Recall@5 | MRR | nDCG@5 | Hit in top 5 |
|---|---|---|---|---|---|---|
| dense | 0.563 | 0.625 | 0.625 | 0.594 | 0.602 | 10 of 16 |
| bm25 | 0.500 | 0.750 | 0.750 | 0.604 | 0.641 | 12 of 16 |
| hybrid | 0.563 | 0.750 | 0.750 | 0.656 | 0.681 | 12 of 16 |
| hybrid-rerank | 0.563 | 0.625 | 0.688 | 0.609 | 0.629 | 11 of 16 |

Unreachable items (could never score): aapl-8, ohp-13.
Top rerank score of the unanswerable items: aapl-14 -2.36, ohp-15 +2.23, tbt-7 -2.03.
Apple Recall@5 per config was between 0.2 and 0.4.

## After Stage 3a (page-exact chunks, running headers/footers removed)

The human's run after applying the change. Dev split, n = 16, device=cpu, dtype=q8. 95% bootstrap
intervals in brackets.

| Config | Recall@1 | Recall@3 | Recall@5 | MRR | nDCG@5 | Hit in top 5 |
|---|---|---|---|---|---|---|
| dense | 0.563 [0.313, 0.813] | 0.750 [0.500, 0.938] | 0.875 [0.688, 1.000] | 0.674 [0.476, 0.856] | 0.724 [0.547, 0.883] | 14 of 16 |
| bm25 | 0.563 [0.313, 0.813] | 0.813 [0.625, 1.000] | 0.813 [0.625, 1.000] | 0.667 [0.469, 0.854] | 0.704 [0.516, 0.876] | 13 of 16 |
| hybrid | 0.750 [0.563, 0.938] | 0.813 [0.625, 1.000] | 0.813 [0.625, 1.000] | 0.781 [0.594, 0.938] | 0.789 [0.602, 0.954] | 13 of 16 |
| hybrid-rerank | 0.813 [0.625, 1.000] | 0.813 [0.625, 1.000] | 0.813 [0.625, 1.000] | 0.813 [0.625, 1.000] | 0.813 [0.625, 1.000] | 13 of 16 |

Unreachable items: none (before: aapl-8, ohp-13).

Per document, Recall@5 after the change:

| Document | dense | bm25 | hybrid | hybrid-rerank | n |
|---|---|---|---|---|---|
| apple-10k.pdf | 0.600 | 0.600 | 0.600 | 0.600 | 5 |
| oriental-health-policy.pdf | 1.000 | 0.800 | 0.800 | 0.800 | 5 |
| test-bank-terms.pdf | 1.000 | 1.000 | 1.000 | 1.000 | 6 |

Top rerank score of the unanswerable items: aapl-14 -2.359, ohp-15 +3.306, tbt-7 -1.741.

### Before and after, dev split

| Config | Recall@1 | Recall@3 | Recall@5 | MRR | nDCG@5 | Hits in top 5 |
|---|---|---|---|---|---|---|
| dense | 0.563 to 0.563 | 0.625 to 0.750 | 0.625 to 0.875 | 0.594 to 0.674 | 0.602 to 0.724 | 10 to 14 |
| bm25 | 0.500 to 0.563 | 0.750 to 0.813 | 0.750 to 0.813 | 0.604 to 0.667 | 0.641 to 0.704 | 12 to 13 |
| hybrid | 0.563 to 0.750 | 0.750 to 0.813 | 0.750 to 0.813 | 0.656 to 0.781 | 0.681 to 0.789 | 12 to 13 |
| hybrid-rerank | 0.563 to 0.813 | 0.625 to 0.813 | 0.688 to 0.813 | 0.609 to 0.813 | 0.629 to 0.813 | 11 to 13 |

### How to read this

- No config got worse. Hits in the top 5 went up by 4 (dense) and by 1 to 2 (the others).
- Part of the gain is only that two stuck items (aapl-8, ohp-13) can now be scored at all. The rest comes
  from cleaner chunks: footers no longer dilute the text that is embedded, which helps dense search most.
- The intervals still overlap heavily, so do not claim that one config beats another.
- The dev split was used to find this bug (aapl-8, ohp-13), so these numbers are slightly optimistic.
  The test split has not been used to choose anything and must be run once at the end.
- Apple is still the weakest document (3 of 5 dev items found).
- The unanswerable question ohp-15 scores higher than before (+3.3), because the policy mentions the
  topic often. A rerank-score threshold cannot reject it. The language model's own refusal is the second
  gate, and it has not been measured end to end yet.
- The warning "TT: undefined function: 32" during the insurance policy run is pdf.js complaining about a
  font instruction in the Hindi header. It is harmless.

### Real pdf.js inspection after the change

| Document | Chunks spanning 2+ pages | Running lines removed |
|---|---|---|
| apple-10k.pdf | 0 | 58 (one footer pattern, 58 pages) |
| oriental-health-policy.pdf | 0 | 58 (two footer patterns, 29 pages each) |
| hospital-security-policy.pdf | 0 | 0 (scan, no text) |
| test-bank-terms.pdf | 0 | 0 |

`npm test`: 84 of 84 pass.

## Problems found while inspecting, not fixed yet

1. Section context is almost useless on real documents. Headings are found only when the font is larger
   than the body, but real filings and policies use bold text of the same size. In the Apple filing about
   676 of 680 chunks share one wrong section (a cover-page checkbox line), and lines such as
   "Item 1A. Risk Factors" or "4. EXCLUSIONS" are plain text. The text prefixed to every chunk before
   embedding is therefore wrong. (Counts from an approximate extraction; the inspector output shows the
   same: the Apple filing lists only 7 headings and every table row sits under "Apple Inc.")
2. Table rows from the Apple filing split "$" into its own cell and carry no column names
   ("col1: 33,265; col2: $; col3: 210.43"). Currency and percent signs should join the number next to
   them, and multi-column headers such as "2025 Change 2024 Change 2023" need handling.
3. Gold set: aapl-11 to aapl-13 use bare numbers as quotes, aapl-12 and aapl-13 share a quote, and some
   facts appear on several pages (a hit on another correct page counts as a miss). 32 answerable items;
   40 or more are wanted.

## After Stage 3b and 3c (first real run, owner's machine)

Code state: headings (font identity, numbering, page-span rule, kept heading text), table-cell symbol merging,
two-column reading. This run was made BEFORE the later "wrapped fragment" rule (see the last bullet).

### Dev split, before (Stage 3a) and after

| Config | Recall@1 | Recall@3 | Recall@5 | MRR | nDCG@5 | Hits in top 5 |
|---|---|---|---|---|---|---|
| dense | 0.563 to 0.375 | 0.750 to 0.813 | 0.875 to 0.875 | 0.674 to 0.575 | 0.724 to 0.651 | 14 to 14 |
| bm25 | 0.563 to 0.625 | 0.813 to 0.813 | 0.813 to 0.813 | 0.667 to 0.698 | 0.704 to 0.727 | 13 to 13 |
| hybrid | 0.750 to 0.563 | 0.813 to 0.813 | 0.813 to 0.813 | 0.781 to 0.688 | 0.789 to 0.720 | 13 to 13 |
| hybrid-rerank | 0.813 to 0.688 | 0.813 to 0.813 | 0.813 to 0.875 | 0.813 to 0.755 | 0.813 to 0.785 | 13 to 14 |

Unreachable items: none (ohp-1 was unreachable in an earlier version of this stage and is fixed).

### How to read this

- The gate (hits in top 5 not lower than 14, 13, 13, 13) passes. hybrid-rerank gained one item (ohp-13).
- Top-1 quality fell for dense, hybrid and hybrid-rerank (MRR down by 0.06 to 0.10), and rose slightly for bm25.
  With 16 items the intervals overlap heavily, so this may be noise. A likely contributor is on the policy:
  a sentence fragment was used as a section prefix for at least a third of its chunks. A rule against such
  fragments was added after this run and has not been measured yet.
- Apple: 224 distinct section values, largest share 8.1% (the exhibit list), the cover-page prefix is gone.
  Table rows: 321, none with a lone currency cell, 256 have a header, 66 fall back to col<N> names.
- Policy: 89 headings, 81 distinct sections; the top section prefixes were sentence fragments (see above).
- Not measured here: abstention, the test split.

### After the wrapped-fragment rule (second real run)

| Config | Recall@1 | Recall@3 | Recall@5 | MRR | nDCG@5 | Hits in top 5 |
|---|---|---|---|---|---|---|
| dense | 0.313 | 0.813 | 0.813 | 0.531 | 0.603 | 13 |
| bm25 | 0.625 | 0.813 | 0.813 | 0.698 | 0.727 | 13 |
| hybrid | 0.500 | 0.813 | 0.813 | 0.656 | 0.697 | 13 |
| hybrid-rerank | 0.625 | 0.813 | 0.813 | 0.708 | 0.735 | 13 |

Unreachable items: none.

- Strict gate (hits in top 5 at least 14, 13, 13, 13) is NOT met: dense has 13. The item lost is ohp-13, whose gold
  quote is the single word "Cataract" (a fragile gold item). It was found by dense and hybrid-rerank in the previous run
  and not found by any config in this run.
- MRR for dense, hybrid and hybrid-rerank went down in every run since Stage 3a:
  dense 0.674, 0.575, 0.531; hybrid 0.781, 0.688, 0.656; hybrid-rerank 0.813, 0.755, 0.708. bm25 is flat.
  Cause not established. One hypothesis, not tested: the section names now differ per chunk and are part of the
  indexed text. An ablation (index without the section) would test it.
- The target of the fragment rule worked: the sentence-fragment prefixes are gone from the policy.
  The largest shared path is now 32.8% of policy chunks (a heading "6.14Sterility..." followed by "7.4..." and "7.6..."
  nested under it, because "6.14Sterility" has no space after the number and is not read as a numbered heading).
- With 16 dev items the intervals overlap heavily. Do not tune further on these numbers.

## Extraction (heading) scores, from eval/extract-eval.mjs

Labels: Apple and the policy were marked by the owner; the RBI direction was marked by the assistant from the PDF itself
(borderline sub-labels left as ?). Recall is measured against labelled headings only, so it is a lower bound on misses.

| Document | Code state | Precision | Recall | Notes |
|---|---|---|---|---|
| Apple 10-K | before the fixes below (owner's run) | 88.8% (190 right, 24 wrong) | 89.2% (23 missed) | all 23 misses were on pages 26, 37, 56: dense pages demoted by the crowded-page guard; size signal 0 of 7 right (cover lines) |
| Oriental policy | before the fixes below (owner's run) | 86.8% (66 right, 10 wrong) | 75.0% (22 missed) | 13 misses were top-level numbered titles ("6. GENERAL EXCLUSIONS:"); number signal 51 of 51 right |
| RBI Master Direction | after the fixes | 88.7% (63 right, 8 wrong) | 98.4% (1 missed) | wrong ones: 4 second lines of wrapped titles, 1 table header, 1 italic note, 1 quoted phrase inside a paragraph, 1 "Conduct Directions, 2022" |

Fixes made after the first two rows (not yet re-scored on Apple and the policy): minority-rotated text (watermarks) dropped;
footnote markers dropped; the crowded-page guard now demotes two-cell lines only; single-level numbered titles added;
wrapped all-caps or lowercase heading lines merged into one heading; a distinct-font paragraph needs 4 lines to be rejected.

## Dev split after the second round of heading fixes (owner's run, code v5)

| Config | Recall@1 | Recall@3 | Recall@5 | MRR | nDCG@5 | Hits in top 5 |
|---|---|---|---|---|---|---|
| dense | 0.375 [0.188, 0.625] | 0.750 [0.563, 0.938] | 0.813 [0.625, 1.000] | 0.554 [0.375, 0.731] | 0.619 [0.440, 0.783] |
| bm25 | 0.750 [0.500, 0.938] | 0.813 [0.625, 1.000] | 0.875 [0.688, 1.000] | 0.783 [0.588, 0.950] | 0.805 [0.618, 0.962] |
| hybrid | 0.500 [0.250, 0.750] | 0.875 [0.688, 1.000] | 0.875 [0.688, 1.000] | 0.688 [0.500, 0.844] | 0.737 [0.565, 0.885] |
| hybrid-rerank | 0.625 [0.375, 0.875] | 0.813 [0.625, 1.000] | 0.813 [0.625, 1.000] | 0.719 [0.531, 0.906] | 0.743 [0.556, 0.914] |

Unreachable items: none. Strict gate (14, 13, 13, 13): dense is one item short (ohp-8 lost, ohp-13 regained); bm25 and hybrid are above it. Policy extraction after v5: precision 64.4% because list items such as '1 Stapedotomy' (page 20) became headings; fixed in v6 (bare-number list items need a title-like form), not yet re-scored.
