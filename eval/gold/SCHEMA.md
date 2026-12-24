# Gold Set Schema

Each line in a `.jsonl` file is one JSON object. `doc` must exactly match a PDF filename in `eval/corpus/`.

```json
{
  "id": "unique-id",
  "doc": "document.pdf",
  "question": "Question",
  "expected": "Human-verified answer",
  "type": "table lookup|numeric|narrative",
  "answerable": true,
  "gold": {
    "page": 1,
    "quote": "Exact supporting quotation",
    "valid_pages": [
      {
        "page": 2,
        "quote": "Exact supporting quotation on this additional page"
      }
    ]
  },
  "split": "dev"
}
```

## Required fields

- `id`: unique identifier across all gold JSONL files.
- `doc`: exact corpus PDF filename.
- `question`: natural-language evaluation query.
- `expected`: human-verified answer; do not infer beyond the cited evidence.
- `type`: question category (currently `narrative`, `numeric`, `table lookup`, or `cross-year comparison`).
- `answerable`: whether the supplied corpus document contains enough evidence to answer the question.
- `split`: `dev` or `test`.

## Evidence fields

For an answerable item:

- `gold.page` is the **primary physical PDF page**, numbered from 1. It is not the printed page number shown in the document.
- `gold.quote` is an exact supporting quote on that primary page.
- `gold.valid_pages` is optional. It contains **additional physical PDF pages** that independently support the same answer. Each entry has its own `page` and exact `quote`.
- Do not repeat the primary page in `valid_pages`.
- Do not mark a page valid merely because it mentions the same topic. The page must independently support the answer.
- Quotes must be short enough to occur within one retrieval chunk where possible. They must be present on the specified physical PDF page after the project's normal text normalization.

For an unanswerable item, set `gold.page` and `gold.quote` to `null` and `TO_FILL`, respectively, as in the existing test-bank convention. Do not add `valid_pages`.

The evaluator treats the primary evidence pair and every `valid_pages` entry as acceptable evidence. The quote must match a chunk on the same physical page and in the same document.
