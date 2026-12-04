import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import puppeteer from "puppeteer-core";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfTextItemsToLayoutItems } from "../public/js/core/pdftext.js";
import { buildChunks, groupLines } from "../public/js/core/layout.js";
import { highlightVerticalExtent } from "../public/js/core/highlight.js";
import { isPeriodLikeHeading } from "../public/js/core/table.js";
import {
  chromeProfileDir,
  createStaticServer,
  findChrome,
  listenOnFreePort,
  projectRoot,
  testPdfPath,
} from "./browser-smoke-helpers.mjs";

const screenshotPath = resolve(projectRoot, "eval/out/evidence.png");
const genericPdfPath = resolve(projectRoot, "eval/corpus/test-generic-tables.pdf");
const consoleErrors = [];
const cspViolations = [];
const askRequests = [];
const scenarioResults = [];
const contextChecks = [];
let browser;
let server;
let canvasFound = false;
let highlightCount = 0;
let highlightsInsideCanvas = false;
let metaText = "";
let failureMessageShown = false;
let fatalError;
let tableGeometry;
let renderedGeometry;
let scenarios = [];
let genericPdfStatus = "not present; skipped.";

async function readPdfChunks(path) {
  const bytes = readFileSync(path);
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    enableXfa: false,
    disableAutoFetch: true,
    standardFontDataUrl: `${resolve("public/vendor/pdfjs/standard_fonts").replace(/\\/g, "/")}/`,
  }).promise;
  const items = [];
  const pageItems = new Map();
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pageItems.set(pageNumber, content.items);
    items.push(...pdfTextItemsToLayoutItems(content.items, pageNumber));
  }
  const lines = groupLines(items);
  return { pdf, chunks: buildChunks({ docId: "inspect", lines }), lines, pageItems };
}

function findSourceLine(parsed, row) {
  const line = parsed.lines.find((candidate) =>
    candidate.page === row.page && candidate.cells.join(" | ") === row.text);
  if (!line) throw new Error("Could not find the source line for the table row.");
  const sourceItem = parsed.pageItems.get(row.page)
    .filter((item) => item.str?.trim() && line.cells.some((cell) => cell.includes(item.str.trim())))
    .sort((a, b) => Math.abs(a.transform[5] - line.y) - Math.abs(b.transform[5] - line.y))[0];
  if (!sourceItem) throw new Error("Could not map the table line to a PDF.js text item.");
  return { pdf: parsed.pdf, row, line, sourceItem };
}

function makeScenarios(row, group) {
  const headers = row.table.header;
  const cells = row.table.cells;
  const label = cells[0];
  const value = cells[1];
  const correctHeading = headers[1];
  const wrongHeading = headers[2];
  return [
    {
      group,
      question: `What value is listed for ${label} in ${wrongHeading}?`,
      pickWord: label,
      expectedHeader: headers.join(" | "),
      rowText: row.text,
      expectedStatus: "unsupported",
      claimText: `${label} has ${value} in ${wrongHeading}.`,
      quote: row.text,
    },
    {
      group,
      question: `What value is listed for ${label} in ${correctHeading}?`,
      pickWord: label,
      expectedHeader: headers.join(" | "),
      rowText: row.text,
      expectedStatus: "supported",
      claimText: `${label} has ${value} in ${correctHeading}.`,
      quote: row.text,
    },
    ...(group === "test-bank" ? [{
      group,
      question: `What value is listed for ${label}?`,
      pickWord: label,
      expectedHeader: headers.join(" | "),
      rowText: row.text,
      expectedStatus: "partial",
      claimText: `${label} has ${value}.`,
      quote: row.text,
    }] : []),
  ];
}

function genericScenarios(parsed) {
  const rows = parsed.chunks.filter((chunk) => chunk.type === "table_row" && chunk.table?.header.length >= 3);
  const planRow = rows.find((row) => row.table.header.slice(1, 3).every((heading) => !isPeriodLikeHeading(heading)));
  const quarterRow = rows.find((row) => row.table.header.slice(1, 3).every((heading) => /^q[1-4]$/i.test(heading)));
  const columnCheckRow = rows.find((row) => {
    const plusColumn = row.table.header.indexOf("Plus");
    const proColumn = row.table.header.indexOf("Pro");
    return plusColumn > 0
      && proColumn > 0
      && row.table.cells[0]?.toLowerCase().includes("storage")
      && row.table.cells[plusColumn] === "200"
      && row.table.cells[proColumn] !== "200";
  });
  if (!planRow || !quarterRow || !columnCheckRow) {
    throw new Error("The generic table PDF needs plan-word, quarter-heading, and Plus/Pro storage rows.");
  }
  const columnCheckScenarios = [
    {
      group: "generic-column-check",
      question: "What is the storage on the Plus plan?",
      pickWord: columnCheckRow.table.cells[0],
      expectedHeader: columnCheckRow.table.header.join(" | "),
      rowText: columnCheckRow.text,
      expectedStatus: "supported",
      claimText: "The Plus plan provides 200 GB of storage.",
      quote: columnCheckRow.text,
    },
    {
      group: "generic-column-check",
      question: "What is the storage on the Pro plan?",
      pickWord: columnCheckRow.table.cells[0],
      expectedHeader: columnCheckRow.table.header.join(" | "),
      rowText: columnCheckRow.text,
      expectedStatus: "unsupported",
      claimText: "The Pro plan provides 200 GB of storage.",
      quote: columnCheckRow.text,
    },
  ];
  return [
    ...makeScenarios(planRow, "plan-word").slice(0, 2),
    ...makeScenarios(quarterRow, "quarter").slice(0, 2),
    ...columnCheckScenarios,
  ];
}

async function intercept(request) {
  const url = new URL(request.url());
  if (url.pathname === "/api/config" && request.method() === "GET") {
    return request.respond({
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({ appName: "DocLens", turnstileSiteKey: "stub", limits: {} }),
    });
  }
  if (url.href === "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit") {
    return request.respond({
      status: 200,
      contentType: "text/javascript; charset=utf-8",
      body: 'window.turnstile = { render(el, opts){ setTimeout(() => opts.callback("stub-token"), 0); return "w1"; }, remove(){} };',
    });
  }
  if (url.pathname === "/api/session" && request.method() === "POST") {
    return request.respond({
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({ token: "stub", expiresIn: 1800 }),
    });
  }
  if (url.pathname === "/api/ask" && request.method() === "POST") {
    const body = JSON.parse(request.postData() || "{}");
    const scenario = scenarios.find((entry) => entry.question === body.question);
    const context = scenario && body.contexts?.find((item) => item.text.includes(scenario.pickWord));
    askRequests.push({ question: body.question, contexts: body.contexts, pickWord: scenario?.pickWord });
    if (!scenario || !context) {
      return request.respond({
        status: 500,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({ error: { message: "Expected evidence context was not found for the scenario." } }),
      });
    }
    return request.respond({
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({
        abstain: false,
        reason: "",
        dropped: 0,
        provider: "stub",
        claims: [{
          text: scenario.claimText,
          chunkIds: [context.id],
          quote: scenario.quote,
          quoteFound: true,
        }],
      }),
    });
  }
  return request.continue();
}

async function uploadPdf(page, path) {
  const before = await page.$$eval(".doclist li", (items) => items.length);
  const changeCount = await page.evaluate(() => window.__evidenceFileChangeCount || 0);
  const fileInput = await page.$("#file");
  await fileInput.uploadFile(path);
  const gotChangeEvent = await page.waitForFunction(
    (count) => window.__evidenceFileChangeCount > count,
    { timeout: 1_500 },
    changeCount,
  ).then(() => true, () => false);
  if (!gotChangeEvent) {
    await page.$eval("#file", (input) => input.dispatchEvent(new Event("change", { bubbles: true })));
  }
  const progressTimer = setInterval(async () => {
    const progress = await page.$eval("#progress", (el) => el.textContent).catch(() => "");
    console.log(`[evidence] progress="${progress}"`);
  }, 10_000);
  try {
    await page.waitForFunction(
      (count) => document.querySelectorAll(".doclist li").length > count,
      { timeout: 240_000 },
      before,
    );
  } finally {
    clearInterval(progressTimer);
  }
}

async function runScenario(page, scenario) {
  await page.locator("#question").fill(scenario.question);
  await page.locator("#ask-btn").click();
  await page.waitForSelector(".claim", { timeout: 120_000 });
  const { actualStatus, reasonText } = await page.$eval(".claim", (claim) => ({
    actualStatus: claim.dataset.status || "",
    reasonText: claim.querySelector(".margin p")?.textContent || "",
  }));
  const request = askRequests.filter((entry) => entry.question === scenario.question).at(-1);
  const context = request?.contexts.find((entry) => entry.text.includes(scenario.pickWord));
  const lines = context?.text.split("\n") || [];
  contextChecks.push({
    question: scenario.question,
    text: context?.text || "",
    ok: lines.length === 2 && lines[0] === scenario.expectedHeader && lines[1] === scenario.rowText,
  });
  scenarioResults.push({
    group: scenario.group,
    question: scenario.question,
    expectedStatus: scenario.expectedStatus,
    actualStatus,
    reasonText,
  });
}

async function captureHighlight(page) {
  await page.locator(".claim button.link").click();
  await page.waitForFunction(() => document.querySelector("#page-wrap .hl"), { timeout: 60_000 });
  const rendered = await page.evaluate(() => {
    const wrap = document.querySelector("#page-wrap");
    const canvas = wrap?.querySelector("canvas");
    const highlight = wrap?.querySelector(".hl");
    const canvasRect = canvas?.getBoundingClientRect();
    const highlightRect = highlight?.getBoundingClientRect();
    return {
      canvasFound: Boolean(canvas),
      highlightCount: wrap?.querySelectorAll(".hl").length || 0,
      highlightsInsideCanvas: Boolean(canvasRect && highlightRect
        && highlightRect.left >= canvasRect.left
        && highlightRect.top >= canvasRect.top
        && highlightRect.right <= canvasRect.right
        && highlightRect.bottom <= canvasRect.bottom),
      metaText: document.querySelector("#source-meta")?.textContent || "",
      failureMessageShown: wrap?.textContent.includes("Couldn't draw this page") || false,
      canvasSize: canvas ? {
        width: canvas.width,
        height: canvas.height,
        cssWidth: canvasRect.width,
        cssHeight: canvasRect.height,
      } : null,
      highlightRect: highlightRect ? {
        left: Number.parseFloat(highlight.style.left),
        top: Number.parseFloat(highlight.style.top),
        width: highlightRect.width,
        height: highlightRect.height,
      } : null,
    };
  });
  const pdfPage = await tableGeometry.pdf.getPage(tableGeometry.row.page);
  const base = pdfPage.getViewport({ scale: 1 });
  const scale = rendered.canvasSize.width / base.width;
  const viewport = pdfPage.getViewport({ scale });
  const [bottom, top] = highlightVerticalExtent(tableGeometry.line.bbox[1], tableGeometry.line.fontSize);
  const [x1, y1] = viewport.convertToViewportPoint(tableGeometry.line.bbox[0], bottom);
  const [x2, y2] = viewport.convertToViewportPoint(tableGeometry.line.bbox[2], top);
  return {
    ...rendered,
    pdfItem: {
      str: tableGeometry.sourceItem.str,
      transform: tableGeometry.sourceItem.transform,
      width: tableGeometry.sourceItem.width,
      height: tableGeometry.sourceItem.height,
    },
    line: { fontSize: tableGeometry.line.fontSize, bbox: tableGeometry.line.bbox },
    viewportRectangle: {
      left: Math.min(x1, x2),
      top: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
    },
    lineHeightCssPx: tableGeometry.line.fontSize * scale,
    highlightHeightRatio: rendered.highlightRect.height / (tableGeometry.line.fontSize * scale),
  };
}

try {
  const executablePath = findChrome();
  if (!executablePath) throw new Error("Chrome not found; set CHROME_PATH or install Chrome.");
  if (!existsSync(testPdfPath)) throw new Error("Smoke-test PDF is missing.");

  const bankPdf = await readPdfChunks(testPdfPath);
  const bankRow = bankPdf.chunks.find((chunk) => chunk.type === "table_row" && chunk.text.includes("Premium Savings"));
  if (!bankRow) throw new Error("No matching table row found in the evidence PDF.");
  tableGeometry = findSourceLine(bankPdf, bankRow);
  scenarios = makeScenarios(bankRow, "test-bank");

  let genericScenarioSet = [];
  if (existsSync(genericPdfPath)) {
    const genericPdf = await readPdfChunks(genericPdfPath);
    genericScenarioSet = genericScenarios(genericPdf);
    scenarios.push(...genericScenarioSet);
    genericPdfStatus = "present; plan-word, quarter, and Plus/Pro scenarios included.";
  }

  mkdirSync(chromeProfileDir, { recursive: true });
  mkdirSync(resolve(projectRoot, "eval/out"), { recursive: true });
  server = createStaticServer();
  const port = await listenOnFreePort(server);
  const url = `http://127.0.0.1:${port}/`;
  console.log(`[evidence] Serving public/ at ${url}`);
  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    userDataDir: chromeProfileDir,
    args: ["--no-first-run", "--no-default-browser-check"],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    void intercept(request).catch(() => request.abort().catch(() => {}));
  });
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    window.__evidenceCspViolations = [];
    addEventListener("securitypolicyviolation", (event) => {
      window.__evidenceCspViolations.push({
        directive: event.violatedDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
      });
    });
  });

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.$eval("#file", (input) => {
    window.__evidenceFileChangeCount = 0;
    input.addEventListener("change", () => { window.__evidenceFileChangeCount += 1; });
  });
  console.log("[evidence] Uploading test-bank-terms.pdf and waiting for indexing.");
  await uploadPdf(page, testPdfPath);
  for (const scenario of scenarios.filter((entry) => entry.group === "test-bank")) {
    await runScenario(page, scenario);
  }
  renderedGeometry = await captureHighlight(page);
  ({
    canvasFound,
    highlightCount,
    highlightsInsideCanvas,
    metaText,
    failureMessageShown,
  } = renderedGeometry);

  if (genericScenarioSet.length) {
    console.log("[evidence] Uploading test-generic-tables.pdf and waiting for indexing.");
    await uploadPdf(page, genericPdfPath);
    for (const scenario of genericScenarioSet) await runScenario(page, scenario);
  }

  cspViolations.push(...await page.evaluate(() => window.__evidenceCspViolations || []));
  await page.$("#source").then((source) => source.screenshot({ path: screenshotPath }));
} catch (error) {
  fatalError = error;
  console.log(`[evidence] Fatal: ${error.message}`);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server?.listening) await new Promise((resolveClose) => server.close(resolveClose));
}

const statusesMatch = scenarios.every((scenario, index) => {
  const result = scenarioResults[index];
  return result?.expectedStatus === scenario.expectedStatus
    && result?.actualStatus === scenario.expectedStatus;
});
const contextsMatch = contextChecks.length === scenarios.length && contextChecks.every((check) => check.ok);
const highlightRatio = renderedGeometry?.highlightHeightRatio;
const highlightRatioValid = highlightRatio >= 0.8 && highlightRatio <= 2.5;
const ok = !fatalError
  && statusesMatch
  && contextsMatch
  && highlightRatioValid
  && consoleErrors.length === 0
  && cspViolations.length === 0
  && canvasFound
  && highlightCount >= 1
  && highlightsInsideCanvas
  && !metaText.toLowerCase().includes("approximate")
  && !failureMessageShown;

console.log("[evidence] Table highlight geometry:", JSON.stringify(renderedGeometry));
console.log(JSON.stringify({
  ok,
  scenarios: scenarioResults,
  capturedTableContext: contextChecks[0]?.text || "",
  contextChecks,
  highlightMetrics: renderedGeometry ? {
    highlightHeightCssPx: renderedGeometry.highlightRect.height,
    renderedLineHeightCssPx: renderedGeometry.lineHeightCssPx,
    ratio: renderedGeometry.highlightHeightRatio,
  } : null,
  genericPdfStatus,
  scenarioCoverage: {
    ran: scenarioResults.map(({ group, question }) => ({ group, question })),
    skipped: existsSync(genericPdfPath)
      ? []
      : [{ group: "generic-table scenarios", reason: "test-generic-tables.pdf is not present." }],
  },
  consoleErrors,
  cspViolations,
  canvasFound,
  highlightCount,
  highlightsInsideCanvas,
  metaText,
  failureMessageShown,
  screenshotPath: "eval/out/evidence.png",
}, null, 2));
process.exitCode = ok ? 0 : 1;
