// UI wiring. All DOM is built with createElement/textContent; no HTML strings, so document or
// model text can never become markup.
import * as api from "./api.js";
import { makeChallenge } from "./challenge.js";
import { loadPdf, UserError } from "./ingest.js";
import { embedDocuments, embedQuery, rerank } from "./embed.js";
import { Index } from "./retrieve.js";
import { answer } from "./ask.js";
import { highlightVerticalExtent, highlightPercentRect } from "./core/highlight.js";
import { INGEST } from "./config.js";

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const SAFE = new Set(["class", "id", "type", "for", "role", "disabled", "hidden", "aria-label", "aria-live", "aria-pressed", "tabindex", "data-status"]);

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "onclick") el.addEventListener("click", v);
    else if (SAFE.has(k) && v !== false && v != null) el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) el.append(kid);
  return el;
}

function mark(status, i = 0) {
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of [["viewBox", "0 0 20 20"], ["width", "20"], ["height", "20"], ["aria-hidden", "true"], ["class", `mark mark-${status}`]]) svg.setAttribute(k, v);
  svg.style.setProperty("--i", String(i));
  const add = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svg.append(e); };
  if (status === "supported") add("path", { d: "M4 10.5l4 4 8-9", fill: "none", pathLength: "1" });
  else if (status === "unsupported") add("path", { d: "M5 5l10 10M15 5L5 15", fill: "none" });
  else { add("circle", { cx: "10", cy: "10", r: "7", fill: "none" }); if (status === "partial") add("path", { d: "M10 3a7 7 0 0 1 0 14z" }); }
  return svg;
}

const LABEL = { supported: "Supported", partial: "Partly supported", unsupported: "Unsupported" };
const docs = new Map();
const index = new Index();
const state = { claims: [], selected: -1, nextDoc: 1, busy: false, getToken: null };

function say(msg) { const m = $("message"); m.textContent = msg || ""; m.hidden = !msg; }
function renderDocs() {
  const ul = $("doclist");
  ul.replaceChildren(...[...docs.values()].map((d) => h("li", {}, h("strong", {}, d.title), h("span", {}, `${d.pages} pages, ${d.chunks} passages`))));
}

async function addFile(file) {
  const id = `d${state.nextDoc++}`;
  const t0 = performance.now();
  const progress = (t) => { $("progress").textContent = t; };
  try {
    const parsed = await loadPdf(file, id, progress);
    for (let i = 0; i < parsed.chunks.length; i += INGEST.embedBatch) {
      const batch = parsed.chunks.slice(i, i + INGEST.embedBatch);
      progress(`Indexing passages ${Math.min(i + batch.length, parsed.chunks.length)} of ${parsed.chunks.length}`);
      let vecs;
      try {
        vecs = await embedDocuments(batch.map((c) => c.indexText));
      } catch (err) {
        console.error("embedding failed", err);
        throw new UserError("The search model couldn't be loaded. Check your connection and try again.");
      }
      batch.forEach((c, j) => index.add(c, vecs[j]));
    }
    docs.set(id, { id, title: parsed.title, pdf: parsed.pdf, pages: parsed.pages, chunks: parsed.chunks.length });
    renderDocs();
    progress(`Added ${parsed.title}.`);
    console.info("indexing timing", { ms: Math.round(performance.now() - t0), pages: parsed.pages, chunks: parsed.chunks.length });
  } catch (e) {
    progress("");
    if (!(e instanceof UserError)) console.error("addFile failed", e);
    say(e instanceof UserError ? e.message : "Couldn't read that file. Try another PDF.");
  }
}

function clearSource() {
  $("source-meta").textContent = "Open a claim to see where it comes from.";
  const q = $("source-quote");
  q.textContent = "";
  q.hidden = true;
  $("page-wrap").replaceChildren();
  $("source").classList.remove("is-open");
}

function renderAnswer(res) {
  const box = $("answer");
  state.claims = res.claims;
  state.selected = -1;
  if (res.abstain || res.claims.length === 0) {
    clearSource();
    const where = [...new Set(res.found.map((f) => `page ${f.chunk.page}`))].join(", ");
    box.replaceChildren(h("div", { class: "abstain" },
      h("h3", {}, "I couldn't find this in the loaded documents."),
      h("p", {}, res.reason || "The passages don't contain the answer."),
      h("p", {}, where ? `The closest passages were on ${where}.` : "Nothing close was found."),
      h("p", {}, "Try naming a year or a section, or add the document that contains it.")));
    return;
  }
  const ok = res.claims.filter((c) => c.status === "supported").length;
  const items = res.claims.map((c, i) => h("article", { class: "claim", "data-status": c.status, id: `claim-${i}` },
    h("p", { class: "claim-text" }, c.text),
    h("div", { class: "margin" },
      h("div", { class: "status-row" }, mark(c.status, i), h("span", {}, LABEL[c.status])),
      h("p", {}, c.reason),
      h("button", { class: "link", type: "button", onclick: () => openSource(i) }, `Open source, page ${c.chunk.page}`))));
  box.replaceChildren(h("p", { class: "summary" }, `${ok} of ${res.claims.length} claims supported`), ...items);
}

async function openSource(i) {
  const c = state.claims[i];
  if (!c) return;
  state.selected = i;
  document.querySelectorAll(".claim").forEach((el, n) => el.classList.toggle("is-selected", n === i));
  const doc = docs.get(c.chunk.docId);
  $("source-meta").textContent = `${doc.title}, page ${c.chunk.page}${c.chunk.section ? `, ${c.chunk.section}` : ""}${c.exact ? "" : ". The highlight is approximate."}`;
  const q = $("source-quote");
  q.textContent = c.quote;
  q.hidden = !c.quote;
  $("source").classList.add("is-open");
  const wrap = $("page-wrap");
  wrap.replaceChildren();
  try {
    const page = await doc.pdf.getPage(c.chunk.page);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, Math.max(0.6, (wrap.clientWidth || 420) / base.width)) });
    const frame = h("div", { class: "page-frame" });
    const canvas = h("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    frame.append(canvas);
    wrap.append(frame);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    for (const l of c.highlight) {
      if (l.page !== c.chunk.page) continue;
      const [baseline, top] = highlightVerticalExtent(l.bbox[1], l.fontSize);
      const [x1, y1] = viewport.convertToViewportPoint(l.bbox[0], baseline);
      const [x2, y2] = viewport.convertToViewportPoint(l.bbox[2], top);
      const rect = highlightPercentRect(x1, y1, x2, y2, viewport.width, viewport.height);
      const hl = h("div", { class: "hl" });
      hl.style.left = rect.left;
      hl.style.top = rect.top;
      hl.style.width = rect.width;
      hl.style.height = rect.height;
      frame.append(hl);
    }
  } catch (error) {
    console.error("source page render failed", error.name, error.message);
    wrap.append(h("p", {}, "Couldn't draw this page. The quote above is the cited text."));
  }
}

async function onAsk(ev) {
  ev.preventDefault();
  if (state.busy) return;
  const question = $("question").value.trim();
  say("");
  if (!question) return;
  if (docs.size === 0) return say("Add a document first, then ask your question.");
  state.busy = true;
  $("ask-btn").disabled = true;
  $("answer").replaceChildren(h("p", { class: "summary", role: "status" }, "Finding passages and checking claims"));
  const t0 = performance.now();
  try {
    renderAnswer(await answer(question, index, { embedQuery, rerank }, state.getToken));
    console.info("ask timing", { ms: Math.round(performance.now() - t0) });
  } catch (e) {
    clearSource();
    $("answer").replaceChildren();
    say(e instanceof api.ApiError || e instanceof Error ? e.message : "Something went wrong. Try again.");
  } finally {
    state.busy = false;
    $("ask-btn").disabled = false;
  }
}

function onKey(ev) {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || "");
  if (ev.key === "/" && !typing) { ev.preventDefault(); $("question").focus(); return; }
  if (ev.key === "Escape") { $("source").classList.remove("is-open"); return; }
  if (typing || state.claims.length === 0) return;
  if (ev.key === "j" || ev.key === "k") {
    const next = Math.min(state.claims.length - 1, Math.max(0, state.selected + (ev.key === "j" ? 1 : -1)));
    document.getElementById(`claim-${next}`)?.scrollIntoView({ block: "nearest" });
    openSource(next);
  } else if (ev.key === "Enter" && state.selected >= 0) openSource(state.selected);
}

async function init() {
  try {
    const cfg = await api.getConfig();
    $("brand").textContent = cfg.appName;
    document.title = `${cfg.appName}: answers that show their sources`;
    state.getToken = makeChallenge(cfg.turnstileSiteKey, $("challenge"));
  } catch {
    say("Couldn't reach the server. Reload the page to try again.");
  }
  $("file").addEventListener("change", async (e) => { for (const f of e.target.files) await addFile(f); e.target.value = ""; });
  $("ask-form").addEventListener("submit", onAsk);
  $("close-source").addEventListener("click", () => $("source").classList.remove("is-open"));
  document.addEventListener("keydown", onKey);
}
init();
