import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_ASSET_BYTES = 26_214_400;
const publicDir = fileURLToPath(new URL("../public/", import.meta.url));

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

test("public assets stay below the Workers asset size limit", () => {
  const oversized = walk(publicDir)
    .map((path) => ({ path, size: statSync(path).size }))
    .filter(({ size }) => size > MAX_ASSET_BYTES);
  assert.deepEqual(
    oversized.map(({ path, size }) => `${path}: ${size} bytes`),
    [],
  );
});
