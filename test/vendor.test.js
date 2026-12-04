import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { findBareImports } from "../scripts/vendor-import-check.mjs";

const vendorDir = fileURLToPath(new URL("../public/vendor/", import.meta.url));

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:js|mjs)$/.test(entry.name) ? [path] : [];
  });
}

test("findBareImports flags static imports, exports, and side-effect imports", () => {
  assert.deepEqual(findBareImports('import*as x from"some-package";'), [
    { kind: "static", specifier: "some-package" },
  ]);
  assert.deepEqual(findBareImports('export{x}from"some-package";'), [
    { kind: "static", specifier: "some-package" },
  ]);
  assert.deepEqual(findBareImports('import"some-package";'), [
    { kind: "static", specifier: "some-package" },
  ]);
});

test("findBareImports permits relative static imports", () => {
  assert.deepEqual(findBareImports('import*as x from"./local.js";'), []);
});

test("findBareImports permits dynamic imports of Node built-ins", () => {
  assert.deepEqual(findBareImports('import("module");'), []);
});

test("findBareImports flags dynamic imports of other bare packages", () => {
  assert.deepEqual(findBareImports('import("some-package");'), [
    { kind: "dynamic", specifier: "some-package" },
  ]);
});

test("vendored Transformers and ONNX files contain no disallowed bare imports", () => {
  const violations = ["transformers", "ort"]
    .flatMap((directory) => sourceFiles(join(vendorDir, directory)))
    .flatMap((path) => findBareImports(readFileSync(path, "utf8"))
      .map(({ specifier }) => `${relative(vendorDir, path)}: ${specifier}`));
  assert.deepEqual(violations, [], violations.join("\n"));
});
