// Stateless signed session tokens (HMAC-SHA256). Short-lived; carries only a random id and expiry.
const enc = new TextEncoder();
const MAX_TOKEN_LENGTH = 512;

const toB64u = (buf) => {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function requireSecret(secret) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
}
const hmacKey = (secret) =>
  crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export async function issueToken(secret, ttlSeconds, now = Date.now()) {
  requireSecret(secret);
  const sid = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const body = toB64u(enc.encode(JSON.stringify({ v: 1, sid, exp: Math.floor(now / 1000) + ttlSeconds })));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(body));
  return `${body}.${toB64u(sig)}`;
}

export async function verifyToken(secret, token, now = Date.now()) {
  requireSecret(secret);
  if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), fromB64u(parts[1]), enc.encode(parts[0]));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(fromB64u(parts[0])));
    if (p.v !== 1 || !/^[0-9a-f]{32}$/.test(p.sid) || !Number.isFinite(p.exp) || p.exp * 1000 <= now) return null;
    return { sid: p.sid, exp: p.exp };
  } catch {
    return null;
  }
}
