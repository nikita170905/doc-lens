// Strict input validation and model-output validation. Nothing from the model is trusted.
import { normalizeForMatch, matchesQuote, stripControl } from "../public/js/core/text.js";
import { HttpError } from "./security.js";

export const LIMITS = {
  maxQuestionChars: 500,
  maxContexts: 8,
  maxContextChars: 1500,
  maxTotalContextChars: 9000,
  maxClaims: 12,
};
const ID_RE = /^c[0-9]{1,3}$/;
const bad = (msg = "Invalid request.") => new HttpError(400, "bad_request", msg);

export function validateAskRequest(body) {
  for (const k of Object.keys(body)) if (k !== "question" && k !== "contexts") throw bad("Unexpected field.");
  if (typeof body.question !== "string") throw bad("A question is required.");
  const question = stripControl(body.question).trim();
  if (!question || question.length > LIMITS.maxQuestionChars) {
    throw bad(`Questions must be 1 to ${LIMITS.maxQuestionChars} characters.`);
  }
  if (!Array.isArray(body.contexts) || body.contexts.length < 1 || body.contexts.length > LIMITS.maxContexts) {
    throw bad(`Send between 1 and ${LIMITS.maxContexts} passages.`);
  }
  const seen = new Set();
  const contexts = [];
  let total = 0;
  for (const c of body.contexts) {
    if (!c || typeof c !== "object" || Array.isArray(c)) throw bad("Invalid passage.");
    for (const k of Object.keys(c)) if (k !== "id" && k !== "text" && k !== "page") throw bad("Unexpected field in passage.");
    if (typeof c.id !== "string" || !ID_RE.test(c.id) || seen.has(c.id)) throw bad("Invalid passage id.");
    if (typeof c.text !== "string") throw bad("Invalid passage text.");
    const text = stripControl(c.text).trim();
    if (!text || text.length > LIMITS.maxContextChars) throw bad("Passage text has an invalid length.");
    let page = null;
    if (c.page !== undefined && c.page !== null) {
      if (!Number.isInteger(c.page) || c.page < 1 || c.page > 100000) throw bad("Invalid page number.");
      page = c.page;
    }
    seen.add(c.id);
    total += text.length;
    contexts.push({ id: c.id, text, page });
  }
  if (total > LIMITS.maxTotalContextChars) throw bad("Passages are too long in total.");
  return { question, contexts };
}

function parseJsonLoose(raw) {
  if (typeof raw !== "string") return null;
  let s = raw.trim();
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) s = fence[1];
  try {
    return JSON.parse(s);
  } catch {
    /* fall through */
  }
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a >= 0 && b > a) {
    try {
      return JSON.parse(s.slice(a, b + 1));
    } catch {
      /* fall through */
    }
  }
  return null;
}

// Returns only fields we define. Unknown ids are dropped; quotes are checked against the
// cited passages with plain string matching (no model involved).
export function validateModelOutput(raw, contexts) {
  const fail = (reason) => ({ abstain: true, reason, claims: [], dropped: 0 });
  const obj = parseJsonLoose(raw);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return fail("The model did not return a usable answer.");
  const reason = typeof obj.reason === "string" ? stripControl(obj.reason).trim().slice(0, 300) : "";
  if (obj.abstain === true) return { abstain: true, reason: reason || "The passages do not contain the answer.", claims: [], dropped: 0 };
  if (!Array.isArray(obj.claims)) return fail("The model did not return a usable answer.");

  const byId = new Map(contexts.map((c) => [c.id, normalizeForMatch(String(c.text || "").replace(/\|/g, " "))]));
  const claims = [];
  let dropped = 0;
  for (const c of obj.claims.slice(0, LIMITS.maxClaims)) {
    if (!c || typeof c !== "object" || typeof c.text !== "string") { dropped++; continue; }
    const text = stripControl(c.text).trim().slice(0, 600);
    const ids = Array.isArray(c.chunk_ids)
      ? [...new Set(c.chunk_ids.filter((i) => typeof i === "string" && byId.has(i)))].slice(0, 4)
      : [];
    if (!text || ids.length === 0) { dropped++; continue; }
    const quote = typeof c.quote === "string" ? stripControl(c.quote).trim().slice(0, 400) : "";
    const nq = normalizeForMatch(quote.replace(/\|/g, " "));
    claims.push({ text, chunkIds: ids, quote, quoteFound: nq.length >= 8 && ids.some((i) => matchesQuote(byId.get(i), nq)) });
  }
  if (claims.length === 0) return { ...fail("The model's answer could not be tied to the passages."), dropped };
  return { abstain: false, reason, claims, dropped };
}
