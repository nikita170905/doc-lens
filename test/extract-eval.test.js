// Extraction evaluation helpers: label files, heading precision/recall, numbering gaps. Made-up text only.
import test from "node:test";
import assert from "node:assert/strict";
import * as X from "../eval/extract-core.js";

test("X1 labelKey ignores case, punctuation, spacing and anything after 60 normalised characters", () => {
  assert.equal(X.labelKey(4, "Alpha  Beta: GAMMA."), X.labelKey(4, "alpha beta gamma"));
  assert.notEqual(X.labelKey(4, "Alpha"), X.labelKey(5, "Alpha"));
  const long = "word ".repeat(30);
  assert.equal(X.labelKey(1, long), X.labelKey(1, `${long} and more text after`));
});

test("X2 parseLabels reads Y, N and ? lines, keeps pipes inside the text and skips comments", () => {
  const text = ["# comment", "", "Y | p4 | font | Alpha | Beta", "N | p5 | size | Gamma", "? | p6 | missed? | Delta"].join("\n");
  const labels = X.parseLabels(text);
  assert.equal(labels.size, 3);
  assert.equal(labels.get(X.labelKey(4, "Alpha | Beta")).mark, "Y");
  assert.equal(labels.get(X.labelKey(5, "Gamma")).mark, "N");
  assert.equal(labels.get(X.labelKey(6, "Delta")).mark, "?");
});

test("X3 formatCandidate and parseLabels round-trip", () => {
  const line = X.formatCandidate({ mark: "Y", page: 7, signal: "number", text: "3.1 Alpha: beta" });
  const labels = X.parseLabels(line);
  assert.equal([...labels.values()][0].mark, "Y");
  assert.equal([...labels.values()][0].page, 7);
});

test("X4 mergeLabels fills known marks and leaves the rest as ?", () => {
  const labels = X.parseLabels("Y | p1 | font | Alpha\nN | p2 | size | Beta");
  const merged = X.mergeLabels([{ page: 1, signal: "font", text: "Alpha" }, { page: 2, signal: "size", text: "Beta" }, { page: 3, signal: "font", text: "Gamma" }], labels);
  assert.deepEqual(merged.map((c) => c.mark), ["Y", "N", "?"]);
});

test("X5 extractMetrics: precision over labelled detections, recall over Y labels, per signal, unlabelled counted apart", () => {
  const labels = X.parseLabels(["Y | p1 | font | Alpha", "N | p1 | font | Beta", "Y | p2 | number | Gamma", "Y | p3 | missed? | Delta", "? | p4 | font | Eps"].join("\n"));
  const detected = [
    { page: 1, text: "Alpha", headingBy: "font" },
    { page: 1, text: "Beta", headingBy: "font" },
    { page: 2, text: "Gamma", headingBy: "number" },
    { page: 4, text: "Eps", headingBy: "font" },
    { page: 9, text: "Zeta", headingBy: "size" },
  ];
  const m = X.extractMetrics(detected, labels);
  assert.equal(m.truePositive, 2);
  assert.equal(m.falsePositive, 1);
  assert.equal(m.precision, 2 / 3);
  assert.equal(m.labelledYes, 3);
  assert.equal(m.recall, 2 / 3);
  assert.deepEqual(m.missed.map((x) => x.text), ["Delta"]);
  assert.deepEqual(m.falsePositives.map((x) => x.text), ["Beta"]);
  assert.equal(m.unlabelledDetected, 2);
  assert.deepEqual(m.bySignal.font, { truePositive: 1, falsePositive: 1 });
  assert.deepEqual(m.bySignal.number, { truePositive: 1, falsePositive: 0 });
});

test("X6 extractMetrics returns null rates when nothing is labelled", () => {
  const m = X.extractMetrics([{ page: 1, text: "Alpha", headingBy: "font" }], new Map());
  assert.equal(m.precision, null);
  assert.equal(m.recall, null);
});

test("X7 numberingGaps reports skipped numbers between two seen numbers of the same group", () => {
  const gaps = X.numberingGaps(["3.1 Alpha", "3.2 Beta", "3.4 Delta", "3.19 X", "3.22 Y", "6.14Sterility", "6.16 Z", "7.1 Other"]);
  assert.deepEqual(gaps, ["3.3", "3.20", "3.21", "6.15"]);
});

test("X8 numberingGaps ignores consecutive numbers, single-level numbers, huge jumps and deeper levels", () => {
  assert.deepEqual(X.numberingGaps(["3.1 A", "3.2 B", "3.3 C"]), []);
  assert.deepEqual(X.numberingGaps(["1. A", "4. B"]), []);
  assert.deepEqual(X.numberingGaps(["3.1 A", "3.40 B"]), []);
  assert.deepEqual(X.numberingGaps(["3.1.1 A", "3.1.5 B"]), []);
  assert.deepEqual(X.numberingGaps(["3.1.1 A", "3.4.2 B"]), []);
});

test("X9 lowercase y and n are accepted as marks", () => {
  const labels = X.parseLabels("y | p1 | font | Alpha\nn | p1 | font | Beta");
  assert.equal(labels.get(X.labelKey(1, "Alpha")).mark, "Y");
  assert.equal(labels.get(X.labelKey(1, "Beta")).mark, "N");
});

test("X10 a detected multi-line heading matches a label that holds only its first line, on the same page only", () => {
  const labels = X.parseLabels("Y | p62 | font | DESCRIPTION OF THE REGISTRANT SECURITIES");
  const m = X.extractMetrics([{ page: 62, text: "DESCRIPTION OF THE REGISTRANT SECURITIES REGISTERED PURSUANT TO SECTION 12", headingBy: "font" }], labels);
  assert.equal(m.truePositive, 1);
  assert.equal(m.recall, 1);
  const other = X.extractMetrics([{ page: 63, text: "DESCRIPTION OF THE REGISTRANT SECURITIES REGISTERED PURSUANT TO SECTION 12", headingBy: "font" }], labels);
  assert.equal(other.truePositive, 0);
  assert.equal(other.recall, 0);
});

test("X11 very short texts only match exactly, and mergeLabels also accepts prefix matches", () => {
  const labels = X.parseLabels("Y | p1 | font | Mac\nN | p2 | font | Alpha beta gamma delta");
  assert.equal(X.extractMetrics([{ page: 1, text: "Machine learning notes", headingBy: "font" }], labels).truePositive, 0);
  const merged = X.mergeLabels([{ page: 2, signal: "font", text: "Alpha beta gamma delta epsilon" }], labels);
  assert.equal(merged[0].mark, "N");
});
