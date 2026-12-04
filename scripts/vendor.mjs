// Copies browser dependencies into public/vendor so the page loads nothing from third-party CDNs.
// Fails loudly if a file isn't where we expect (package layouts change between versions).
import { cpSync, mkdirSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)); // not .pathname: breaks on Windows paths with spaces
const nm = (p) => join(root, "node_modules", p);
const out = (p) => join(root, "public", "vendor", p);
const copy = (from, to) => { mkdirSync(dirname(out(to)), { recursive: true }); cpSync(from, out(to)); console.log("vendored", to); };
const must = (p) => { if (!existsSync(p)) throw new Error(`Missing ${p}. Run "npm ci" first, or the package layout changed.`); return p; };

copy(must(nm("pdfjs-dist/build/pdf.min.mjs")), "pdfjs/pdf.min.mjs");
copy(must(nm("pdfjs-dist/build/pdf.worker.min.mjs")), "pdfjs/pdf.worker.min.mjs");
const standardFonts = must(nm("pdfjs-dist/standard_fonts"));
mkdirSync(out("pdfjs/standard_fonts"), { recursive: true });
cpSync(standardFonts, out("pdfjs/standard_fonts"), { recursive: true });

const tfDir = must(nm("@huggingface/transformers/dist"));
copy(must(join(tfDir, "transformers.min.js")), "transformers/transformers.min.js");

// CPU/WASM inference is forced in embed.js, so only the normal WASM runtime is needed.
const ortDir = must(nm("onnxruntime-web/dist"));
for (const suffix of ["mjs", "wasm"]) {
  const file = `ort-wasm-simd-threaded.${suffix}`;
  copy(must(join(ortDir, file)), `ort/${file}`);
}
copy(
  must(nm("@fontsource/spectral/files/spectral-latin-400-normal.woff2")),
  "fonts/Spectral-Regular.woff2",
);
copy(
  must(nm("@fontsource/spectral/files/spectral-latin-600-normal.woff2")),
  "fonts/Spectral-SemiBold.woff2",
);
copy(
  must(nm("@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2")),
  "fonts/SchibstedGrotesk-Variable.woff2",
);

const sums = [];
const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : sums.push(`${createHash("sha256").update(readFileSync(join(d, e.name))).digest("hex")}  ${join(d, e.name).slice(out("").length)}`)));
walk(out(""));
writeFileSync(out("SHA256SUMS"), sums.sort().join("\n") + "\n");
console.log("wrote public/vendor/SHA256SUMS");
