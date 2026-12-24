# Evaluation corpus manifest

All physical page counts below were checked from the PDFs supplied for this Phase 2 pass on 2026-12-23. Gold page numbers are physical, 1-based PDF pages, not printed page labels.

| File | Source / identity | Physical pages | Text-layer notes | Redistribution / commit note |
|---|---|---:|---|---|
| `test-bank-terms.pdf` | Self-made sample from the existing Stage 2 corpus | 3 | Text layer present (local corpus) | Yes; tracked in git |
| `test-generic-tables.pdf` | Self-made generic table sample from the existing corpus | 1 | Text layer present (local corpus) | Yes; tracked in git |
| `test-injection.pdf` | Self-made prompt-injection sample based on `test-bank-terms.pdf` | 3 | Text layer present (local corpus) | Yes; tracked in git |
| `apple-10k.pdf` | Apple Inc., Form 10-K for fiscal year ended 2025-09-27. [Supplied source PDF](https://s2.q4cdn.com/470004039/files/doc_earnings/2025/q4/filing/10K-Q4-2025-as-filed.pdf) | 80 | Text layer present on all 80 pages | No; private evaluation copy, do not commit |
| `bert-2019.pdf` | Devlin et al., “BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding.” [arXiv PDF](https://arxiv.org/pdf/1810.04805) | 16 | Text layer present on all 16 pages | Do not redistribute from this bundle; verify applicable paper license before committing |
| `dpr-2020.pdf` | Karpukhin et al., “Dense Passage Retrieval for Open-Domain Question Answering.” [ACL Anthology PDF](https://aclanthology.org/2020.emnlp-main.550.pdf) | 13 | Text layer present on all 13 pages | Do not redistribute from this bundle; verify applicable paper license before committing |
| `nasa.pdf` | GSFC X-673-64-1F, Engineering Drawing Standards Manual, August 1994. [Supplied NASA PDF](https://s3vi.ndc.nasa.gov/ssri-kb/static/resources/NASA%20GSFC-X-673-64-1F.pdf) | 128 | Text layer present on 124/128 pages; physical pages 2, 4, 6 and 8 have no extractable text | No; redistribution status not assessed; keep out of public repository unless confirmed |
| `enggmanual.pdf` | City of Orlando, Engineering Standards Manual, 5th Edition. [Supplied City of Orlando PDF](https://www.orlando.gov/files/sharedassets/public/v/3/documents/engineering/platting/2026_engineeringstandardsmanual.pdf) | 182 | Text layer present on all 182 pages | No; check City reuse terms before committing |
| `oriental-health-policy.pdf` | Oriental Insurance, OIC-Universal Health Insurance Policy (Group), UIN OICHLGP25036V032425 | 29 | Text layer present on all 29 pages | No; private evaluation copy, do not commit |
| `rbi.pdf` | RBI Master Direction – Credit Card and Debit Card – Issuance and Conduct Directions, 2022; updated 2024 | 35 | Text layer present on all 35 pages; this supplied copy has a “Withdrawn” stamp | No; private evaluation copy, do not commit; historical test material only |
| `hospital-security-policy.pdf` | Hospital security policy; source URL not recorded in the original manifest | 40 | Scanned; no extractable text on any page | No; proprietary notice noted in original manifest; keep local only |

## Phase 2 additions

- BERT: 8 questions.
- DPR: 8 questions.
- Apple 10-K: 8 additional questions (existing Apple questions remain in `apple-10k.jsonl`).
- NASA manual: 6 questions.
- Orlando Engineering Standards Manual: 6 questions.
- RBI Master Direction: 10 questions.

Total new questions: 46. Existing gold records: 37. Combined gold set: 83 records.

## Important corpus caveats

1. `test-bank-terms.pdf`, `test-generic-tables.pdf`, and `test-injection.pdf` are present in the local `eval/corpus/` directory.
2. The hospital PDF is a scan with no text layer. It is deliberately not used for text-based Q&A gold labels. Keep it only for scan-detection / OCR limitation tests.
3. The RBI copy is visibly marked “Withdrawn”. Its questions test retrieval against the supplied historical document; they must not be presented as current regulatory guidance.
4. NASA physical PDF pages are not the same as the manual's printed page labels. The gold labels use physical PDF page numbers.
5. The supplied PDFs are retained in the local handoff bundle for convenience. Do not commit or redistribute restricted source PDFs without checking their terms.
