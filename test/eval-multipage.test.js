import test from "node:test";
import assert from "node:assert/strict";
import { checkHit, relevantChunkIds } from "../eval/eval-core.js";


test("retrieval hit accepts an independently verified additional gold page", () => {
  const item = {
    doc: "source.pdf",
    gold: {
      page: 2,
      quote: "Primary evidence phrase.",
      valid_pages: [{ page: 5, quote: "Additional evidence phrase." }],
    },
  };
  const additional = { id: "source:5", docId: "source.pdf", page: 5, text: "This chunk contains Additional evidence phrase." };
  assert.equal(checkHit(additional, item).hit, true);
  assert.equal(checkHit(additional, item).matchedPage, 5);
});

test("additional gold page still requires the quote on that exact page and document", () => {
  const item = {
    doc: "source.pdf",
    gold: {
      page: 2,
      quote: "Primary evidence phrase.",
      valid_pages: [{ page: 5, quote: "Additional evidence phrase." }],
    },
  };
  assert.equal(checkHit({ docId: "source.pdf", page: 5, text: "Unrelated text." }, item).hit, false);
  assert.equal(checkHit({ docId: "other.pdf", page: 5, text: "Additional evidence phrase." }, item).hit, false);
  assert.equal(checkHit({ docId: "source.pdf", page: 2, text: "Additional evidence phrase." }, item).hit, false);
});

test("relevant chunks include primary and additional valid-page evidence", () => {
  const item = {
    doc: "source.pdf",
    gold: {
      page: 2,
      quote: "Primary evidence phrase.",
      valid_pages: [{ page: 5, quote: "Additional evidence phrase." }],
    },
  };
  const chunks = [
    { id: "primary", docId: "source.pdf", page: 2, text: "Primary evidence phrase." },
    { id: "additional", docId: "source.pdf", page: 5, text: "Additional evidence phrase." },
    { id: "wrong-page", docId: "source.pdf", page: 6, text: "Additional evidence phrase." },
  ];
  assert.deepEqual(relevantChunkIds(item, chunks), ["primary", "additional"]);
});
