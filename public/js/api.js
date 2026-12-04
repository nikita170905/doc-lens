// Talks only to our own origin. The session token lives in memory, never in storage or cookies.
export class ApiError extends Error {
  constructor(message, status, code, retryAfter) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

let token = null;
let expiresAt = 0;

async function post(path, body, headers = {}) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(data?.error?.message || "Request failed.", r.status, data?.error?.code, r.headers.get("Retry-After"));
  return data;
}

export async function getConfig() {
  const r = await fetch("/api/config", { credentials: "omit", cache: "no-store" });
  if (!r.ok) throw new ApiError("Couldn't load settings.", r.status);
  return r.json();
}

async function ensureSession(getChallengeToken) {
  if (token && Date.now() < expiresAt - 30000) return token;
  const d = await post("/api/session", { turnstileToken: await getChallengeToken() });
  token = d.token;
  expiresAt = Date.now() + d.expiresIn * 1000;
  return token;
}

export async function ask(question, contexts, getChallengeToken) {
  for (let attempt = 0; ; attempt++) {
    const tk = await ensureSession(getChallengeToken);
    try {
      return await post("/api/ask", { question, contexts }, { Authorization: `Bearer ${tk}` });
    } catch (e) {
      if (e.code === "invalid_session" && attempt === 0) { token = null; continue; }
      throw e;
    }
  }
}
