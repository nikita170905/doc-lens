// One Durable Object instance holds every counter: per-IP, per-session and the global daily
// budget that protects the operator's free quotas. Stores counters only, never content.
import { DurableObject } from "cloudflare:workers";
import { consumeAll } from "./limits-core.js";

const MAX_RULES = 6;

export class Limiter extends DurableObject {
  async consume(rules) {
    if (!Array.isArray(rules) || rules.length === 0 || rules.length > MAX_RULES) throw new Error("bad rules");
    const now = Date.now();
    const records = {};
    for (const r of rules) {
      if (typeof r.key !== "string" || r.key.length > 120) throw new Error("bad key");
      records[r.key] = await this.ctx.storage.get(r.key);
    }
    const res = consumeAll(records, rules, now);
    if (res.allowed) {
      await this.ctx.storage.put(res.updates);
      if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + 3_600_000);
    }
    return { allowed: res.allowed, failedKey: res.failedKey, retryAfterMs: res.retryAfterMs };
  }

  // Hourly cleanup of expired counters so storage cannot grow without bound.
  async alarm() {
    const now = Date.now();
    const all = await this.ctx.storage.list();
    const expired = [];
    for (const [k, v] of all) if (!v || v.resetAt <= now) expired.push(k);
    for (let i = 0; i < expired.length; i += 128) await this.ctx.storage.delete(expired.slice(i, i + 128));
    if (all.size - expired.length > 0) await this.ctx.storage.setAlarm(now + 3_600_000);
  }
}
