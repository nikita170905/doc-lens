import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const forbidden = [
  "Premium Savings",
  "Standard Savings",
  "Sample Savings",
  "test-bank",
  "test-injection",
  "test-generic",
  "INR",
  "1,200",
  "40,000",
  "Basic | Plus",
  "Storage (GB)",
  "Quarterly shipments",
];

function sourceFiles(directory, excluded = "") {
  const files = [];
  for (const entry of readdirSync(directory)) {
    if (entry === excluded) continue;
    const path = resolve(directory, entry);
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path));
    else if (/\.(?:js|mjs)$/.test(entry)) files.push(path);
  }
  return files;
}

test("product JavaScript contains no test-fixture data", () => {
  const productFiles = [
    ...sourceFiles(resolve(projectRoot, "public"), "vendor"),
    ...sourceFiles(resolve(projectRoot, "worker")),
  ];
  const violations = [];
  for (const path of productFiles) {
    const source = readFileSync(path, "utf8");
    for (const value of forbidden) {
      if (source.includes(value)) violations.push(`${relative(projectRoot, path)} contains ${JSON.stringify(value)}`);
    }
  }
  assert.deepEqual(violations, []);
});
