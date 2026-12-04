const staticImports = /\bimport\s*(?:[^'";]*?\bfrom\s*)?(['"])([^'"]+)\1/g;
const staticExports = /\bexport\s*[^'";]*?\bfrom\s*(['"])([^'"]+)\1/g;
const dynamicImports = /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
const nodeBuiltins = new Set(["module", "worker_threads", "fs", "path", "url"]);

function isBareSpecifier(specifier) {
  return !specifier.startsWith("./")
    && !specifier.startsWith("../")
    && !specifier.startsWith("/")
    && !specifier.startsWith("http");
}

export function findBareImports(source) {
  const found = [];
  for (const [pattern, kind] of [[staticImports, "static"], [staticExports, "static"]]) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[2];
      if (isBareSpecifier(specifier)) found.push({ kind, specifier });
    }
  }
  for (const match of source.matchAll(dynamicImports)) {
    const specifier = match[2];
    if (isBareSpecifier(specifier) && !nodeBuiltins.has(specifier) && !specifier.startsWith("node:")) {
      found.push({ kind: "dynamic", specifier });
    }
  }
  return found;
}
