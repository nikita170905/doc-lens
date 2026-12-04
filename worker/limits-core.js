// Pure rate-limit arithmetic (fixed windows). The Durable Object wraps this with storage.
export function consume(rec, now, limit, windowMs) {
  const r = rec && rec.resetAt > now ? { count: rec.count, resetAt: rec.resetAt } : { count: 0, resetAt: now + windowMs };
  if (r.count >= limit) return { allowed: false, rec: r, retryAfterMs: r.resetAt - now };
  r.count += 1;
  return { allowed: true, rec: r, retryAfterMs: 0 };
}

// All-or-nothing: nothing is counted unless every rule passes.
export function consumeAll(records, rules, now) {
  const updates = {};
  for (const rule of rules) {
    const res = consume(records[rule.key], now, rule.limit, rule.windowMs);
    if (!res.allowed) return { allowed: false, failedKey: rule.key, retryAfterMs: res.retryAfterMs, updates: {} };
    updates[rule.key] = res.rec;
  }
  return { allowed: true, updates, retryAfterMs: 0 };
}
