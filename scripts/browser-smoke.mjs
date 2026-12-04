import { existsSync, mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import {
  chromeProfileDir,
  createStaticServer,
  findChrome,
  listenOnFreePort,
  testPdfPath,
} from "./browser-smoke-helpers.mjs";

const consoleErrors = [];
const failedRequests = [];
const cspViolations = [];
const seenFailures = new Set();
let browser;
let server;
let progressText = "";
let messageText = "";
let embedDim = null;
let rerankScores = [];
let fatalError;

try {
  const executablePath = findChrome();
  if (!executablePath) throw new Error("Chrome not found; set CHROME_PATH or install Chrome.");
  if (!existsSync(testPdfPath)) throw new Error(`Smoke-test PDF not found: ${testPdfPath}`);
  mkdirSync(chromeProfileDir, { recursive: true });

  server = createStaticServer();
  const port = await listenOnFreePort(server);
  const url = `http://127.0.0.1:${port}/`;
  console.log(`[smoke] Serving public/ at ${url}`);

  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    userDataDir: chromeProfileDir,
    args: ["--no-first-run", "--no-default-browser-check"],
  });
  const page = await browser.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push({ type: "console", text: message.text() });
  });
  page.on("pageerror", (error) => consoleErrors.push({ type: "page", text: error.message }));
  const recordFailure = (requestUrl, status) => {
    const key = `${requestUrl}\n${status}`;
    if (!seenFailures.has(key)) {
      seenFailures.add(key);
      failedRequests.push({ url: requestUrl, status });
    }
  };
  page.on("response", (response) => {
    if (response.status() >= 400) recordFailure(response.url(), response.status());
  });
  page.on("requestfailed", (request) => {
    recordFailure(request.url(), request.response()?.status() ?? request.failure()?.errorText ?? "failed");
  });
  await page.evaluateOnNewDocument(() => {
    window.__smokeCspViolations = [];
    addEventListener("securitypolicyviolation", (event) => {
      window.__smokeCspViolations.push({
        directive: event.violatedDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
      });
    });
  });

  await page.goto(url, { waitUntil: "domcontentloaded" });
  console.log("[smoke] Uploading test-bank-terms.pdf and waiting for indexing/model loading.");
  await page.$eval("#file", (input) => {
    window.__smokeFileChangeCount = 0;
    input.addEventListener("change", () => { window.__smokeFileChangeCount += 1; });
  });
  const fileInput = await page.$("#file");
  await fileInput.uploadFile(testPdfPath);
  const gotChangeEvent = await page.waitForFunction(
    () => window.__smokeFileChangeCount > 0,
    { timeout: 1_500 },
  ).then(() => true, () => false);
  if (!gotChangeEvent) {
    await page.$eval("#file", (input) => input.dispatchEvent(new Event("change", { bubbles: true })));
  }

  const progressTimer = setInterval(async () => {
    const state = await page.evaluate(() => ({
      progress: document.querySelector("#progress")?.textContent || "",
      message: document.querySelector("#message")?.textContent || "",
    })).catch(() => null);
    if (state) console.log(`[smoke] progress="${state.progress}" message="${state.message}"`);
  }, 10_000);
  try {
    await page.waitForFunction(() => {
      const progress = document.querySelector("#progress")?.textContent || "";
      const message = document.querySelector("#message");
      return progress.includes("Added") || (message && !message.hidden);
    }, { timeout: 240_000 });
  } catch (error) {
    if (!error.name.includes("Timeout")) throw error;
    console.log("[smoke] Timed out waiting for PDF indexing/model loading.");
  } finally {
    clearInterval(progressTimer);
  }

  ({ progressText, messageText } = await page.evaluate(() => ({
    progressText: document.querySelector("#progress")?.textContent || "",
    messageText: document.querySelector("#message")?.hidden
      ? ""
      : document.querySelector("#message")?.textContent || "",
  })));
  console.log("[smoke] Calling embedding and reranking directly.");
  try {
    ({ embedDim, rerankScores } = await page.evaluate(async () => {
      const model = await import("/js/embed.js");
      const vectors = await model.embedDocuments(["hello world"]);
      const scores = await model.rerank("what is the fee", ["The annual fee is 500.", "Unrelated text."]);
      return { embedDim: vectors[0].length, rerankScores: scores };
    }));
  } catch (error) {
    console.log(`[smoke] Direct model check failed: ${error.message}`);
  }
  cspViolations.push(...await page.evaluate(() => window.__smokeCspViolations || []));
} catch (error) {
  fatalError = error;
  console.log(`[smoke] Fatal: ${error.message}`);
} finally {
  if (browser) await browser.close().catch((error) => console.log(`[smoke] Browser close failed: ${error.message}`));
  if (server?.listening) await new Promise((resolveClose) => server.close(resolveClose));
}

const ok = !fatalError
  && consoleErrors.length === 0
  && progressText.includes("Added")
  && embedDim === 384
  && rerankScores.length === 2
  && rerankScores[0] > rerankScores[1]
  && cspViolations.length === 0;
console.log(JSON.stringify({
  ok,
  progressText,
  messageText,
  embedDim,
  rerankScores,
  consoleErrors,
  failedRequests,
  cspViolations,
}, null, 2));
process.exitCode = ok ? 0 : 1;
