# Gold Set Schema

Each line is one JSON object:

```json
{"id":"unique-id","doc":"document.pdf","question":"Question","expected":"Human-verified answer","type":"table lookup|numeric|narrative","answerable":true,"gold":{"page":1,"quote":"TO_FILL"},"split":"dev"}
```

One object per line. `expected` is an optional string containing the human-verified answer. Answerable items require `gold.page`, the PDF's physical 1-based page number, and an exact `gold.quote` contained within one line or one chunk. Unanswerable items use `gold.page` and `gold.quote` as `null` and `TO_FILL`, respectively.
