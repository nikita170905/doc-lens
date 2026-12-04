// Request routing and policy. No Cloudflare-only imports here so it can be unit tested in Node.
import { HttpError, withSecurityHeaders, isSameOrigin, requireMethod, readJsonBody } from "./security.js";
import { issueToken, verifyToken } from "./session.js";
import { verifyTurnstile } from "./turnstile.js";
import { validateAskRequest, validateModelOutput, LIMITS } from "./validate.js";
import { buildMessages } from "./prompt.js";
import { callLLM } from "./llm.js";

const MIN = 60_000;
const DAY = 86_400_000;
const SESSION_TTL_S = 1800;

const intEnv = (v, d, lo, hi) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).slice(0, 32);

export async function handle(request, env, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const url = new URL(request.url);
  try {
    if (!url.pathname.startsWith("/api/")) {
      if (env.ASSETS) return await env.ASSETS.fetch(request);
      return withSecurityHeaders(new Response("Not found", { status: 404 }));
    }
    return withSecurityHeaders(await route(request, env, url, fetchImpl), { api: true });
  } catch (e) {
    if (e instanceof HttpError) {
      return withSecurityHeaders(json({ error: { code: e.code, message: e.message } }, e.status, e.headers), { api: true });
    }
    // Log the error class only. Never log request content, tokens or keys.
    console.error(JSON.stringify({ event: "unhandled", name: e && e.name }));
    return withSecurityHeaders(json({ error: { code: "internal", message: "Something went wrong. Try again." } }, 500), { api: true });
  }
}

async function route(request, env, url, fetchImpl) {
  switch (url.pathname) {
    case "/api/health":
      requireMethod(request, ["GET"]);
      return json({ ok: true });
    case "/api/config":
      requireMethod(request, ["GET"]);
      return json({ appName: env.APP_NAME || "DocLens", turnstileSiteKey: env.TURNSTILE_SITE_KEY || "", limits: LIMITS });
    case "/api/session":
      requireMethod(request, ["POST"]);
      return createSession(request, env, fetchImpl);
    case "/api/ask":
      requireMethod(request, ["POST"]);
      return ask(request, env, fetchImpl);
    default:
      throw new HttpError(404, "not_found", "Not found.");
  }
}

function requireConfigured(env) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !env.IP_SALT || !env.LIMITER) {
    console.error(JSON.stringify({ event: "misconfigured" }));
    throw new HttpError(500, "server_misconfigured", "The service is not configured.");
  }
}

async function limit(env, rules) {
  const stub = env.LIMITER.get(env.LIMITER.idFromName("global"));
  const res = await stub.consume(rules);
  if (res.allowed) return;
  const secs = Math.max(1, Math.ceil(res.retryAfterMs / 1000));
  if (String(res.failedKey).startsWith("global:")) {
    throw new HttpError(503, "budget_exhausted", "Today's free quota is used up. Try again tomorrow.", { "Retry-After": String(secs) });
  }
  throw new HttpError(429, "rate_limited", `You're asking quickly. Wait ${secs} seconds and try again.`, { "Retry-After": String(secs) });
}

async function createSession(request, env, fetchImpl) {
  if (!isSameOrigin(request)) throw new HttpError(403, "forbidden_origin", "Request origin not allowed.");
  requireConfigured(env);
  const body = await readJsonBody(request, 4096);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipHash = await sha256(`${env.IP_SALT}|${ip}`);
  await limit(env, [
    { key: `ip:${ipHash}:sess`, limit: intEnv(env.SESSION_PER_IP_10MIN, 6, 1, 100), windowMs: 10 * MIN },
    { key: "global:sess:day", limit: intEnv(env.GLOBAL_SESSIONS_PER_DAY, 3000, 1, 100000), windowMs: DAY },
  ]);
  if (!(await verifyTurnstile(env, body.turnstileToken, ip, fetchImpl))) {
    throw new HttpError(403, "challenge_failed", "Verification failed. Reload the page and try again.");
  }
  return json({ token: await issueToken(env.SESSION_SECRET, SESSION_TTL_S), expiresIn: SESSION_TTL_S });
}

async function ask(request, env, fetchImpl) {
  if (!isSameOrigin(request)) throw new HttpError(403, "forbidden_origin", "Request origin not allowed.");
  requireConfigured(env);
  const auth = request.headers.get("Authorization") || "";
  const session = auth.startsWith("Bearer ") ? await verifyToken(env.SESSION_SECRET, auth.slice(7)) : null;
  if (!session) throw new HttpError(401, "invalid_session", "Your session expired. Reload the page to continue.");

  const { question, contexts } = validateAskRequest(await readJsonBody(request, 32768));
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipHash = await sha256(`${env.IP_SALT}|${ip}`);
  await limit(env, [
    { key: `sid:${session.sid}:10m`, limit: intEnv(env.ASK_PER_SESSION_10MIN, 8, 1, 1000), windowMs: 10 * MIN },
    { key: `sid:${session.sid}:day`, limit: intEnv(env.ASK_PER_SESSION_DAY, 60, 1, 10000), windowMs: DAY },
    { key: `ip:${ipHash}:ask`, limit: intEnv(env.ASK_PER_IP_10MIN, 20, 1, 1000), windowMs: 10 * MIN },
    { key: "global:ask:day", limit: intEnv(env.GLOBAL_ASK_PER_DAY, 1500, 1, 1000000), windowMs: DAY },
  ]);

  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  let llm;
  try {
    llm = await callLLM(env, buildMessages(question, contexts, nonce), fetchImpl);
  } catch {
    throw new HttpError(502, "llm_unavailable", "The language model is unavailable. Try again shortly.");
  }
  return json({ ...validateModelOutput(llm.text, contexts), provider: llm.provider });
}
