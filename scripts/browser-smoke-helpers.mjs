import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { BASE_HEADERS } from "../worker/security.js";

export const projectRoot = fileURLToPath(new URL("../", import.meta.url));
export const publicDir = resolve(projectRoot, "public");
export const testPdfPath = resolve(projectRoot, "eval/corpus/test-bank-terms.pdf");
export const chromeProfileDir = resolve(projectRoot, "eval/out/chrome-profile");

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

export function findChrome() {
  const candidates = process.env.CHROME_PATH
    ? [process.env.CHROME_PATH]
    : [
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        process.env.LOCALAPPDATA
          ? resolve(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe")
          : "",
      ];
  return candidates.find((candidate) => candidate && existsSync(candidate));
}

function respond(response, status, type, body) {
  response.writeHead(status, { ...BASE_HEADERS, "Content-Type": type });
  response.end(body);
}

export function createStaticServer(config = { appName: "DocLens", turnstileSiteKey: "", limits: {} }) {
  return createServer((request, response) => {
    if (request.method !== "GET") {
      respond(response, 404, "text/plain; charset=utf-8", "Not found");
      return;
    }
    const pathname = new URL(request.url, "http://127.0.0.1").pathname;
    if (pathname === "/api/config") {
      respond(response, 200, "application/json; charset=utf-8", JSON.stringify(config));
      return;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      respond(response, 404, "text/plain; charset=utf-8", "Not found");
      return;
    }
    const requested = decoded === "/" ? "/index.html" : decoded;
    const file = resolve(publicDir, `.${requested}`);
    const localPath = relative(publicDir, file);
    if (localPath.startsWith(`..${sep}`) || localPath === ".." || !existsSync(file) || !statSync(file).isFile()) {
      respond(response, 404, "text/plain; charset=utf-8", "Not found");
      return;
    }
    response.writeHead(200, {
      ...BASE_HEADERS,
      "Content-Type": contentTypes[extname(file).toLowerCase()] || "application/octet-stream",
    });
    createReadStream(file).pipe(response);
  });
}

export async function listenOnFreePort(server) {
  for (let port = 8787; port < 8887; port += 1) {
    try {
      await new Promise((resolveListen, rejectListen) => {
        const onError = (error) => {
          server.off("listening", onListening);
          rejectListen(error);
        };
        const onListening = () => {
          server.off("error", onError);
          resolveListen();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, "127.0.0.1");
      });
      return port;
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error("No free local port found between 8787 and 8886.");
}
