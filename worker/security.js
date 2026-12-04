// Security primitives: headers, origin checks, bounded body reading, error type.
export class HttpError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

// Strict CSP: no inline script or style, no eval, no third-party origins except the
// Turnstile challenge and the Hugging Face CDN used to download model weights.
export const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co",
  "frame-src https://challenges.cloudflare.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

export const BASE_HEADERS = {
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
};

export function withSecurityHeaders(response, { api = false } = {}) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(BASE_HEADERS)) headers.set(k, v);
  if (api) headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Content of public/_headers (static assets bypass the Worker, so they need the same headers).
export function renderHeadersFile() {
  const lines = ["/*"];
  for (const [k, v] of Object.entries(BASE_HEADERS)) lines.push(`  ${k}: ${v}`);
  return lines.join("\n") + "\n";
}

// State-changing requests must come from our own origin. The API uses a bearer token held in
// memory (not a cookie), so classic CSRF does not apply; this is defense in depth.
export function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) return false;
  const site = request.headers.get("Sec-Fetch-Site");
  return !site || site === "same-origin" || site === "none";
}

export function requireMethod(request, allowed) {
  if (!allowed.includes(request.method)) {
    throw new HttpError(405, "method_not_allowed", "Method not allowed.", { Allow: allowed.join(", ") });
  }
}

// Reads at most maxBytes (streaming, so a missing or lying Content-Length cannot bypass the cap).
export async function readJsonBody(request, maxBytes) {
  const type = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!type.startsWith("application/json")) throw new HttpError(415, "unsupported_media_type", "Send JSON.");
  const declared = Number.parseInt(request.headers.get("Content-Length") || "", 10);
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, "too_large", "Request is too large.");
  if (!request.body) throw new HttpError(400, "bad_request", "Request body is required.");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, "too_large", "Request is too large.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new HttpError(400, "bad_request", "Request is not valid JSON.");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "bad_request", "Request must be a JSON object.");
  }
  return parsed;
}
