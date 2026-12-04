// LLM gateway. Keys live only in Worker secrets. Calls are bounded in time, tokens and size.
const MAX_RESPONSE_CHARS = 20000;
const MAX_OUTPUT_TOKENS = 900;
const GROQ_MAX_COMPLETION_TOKENS = 1500;

export async function callLLM(env, messages, fetchImpl = fetch) {
  const failed = [];
  if (env.GROQ_API_KEY) {
    try {
      return { provider: "groq", text: await callGroq(env, messages, fetchImpl) };
    } catch (e) {
      console.error(JSON.stringify({ event: "llm_provider_failed", provider: "groq", reason: e.message }));
      failed.push("groq");
    }
  }
  if (env.AI) {
    try {
      return { provider: "workers-ai", text: await callWorkersAI(env, messages) };
    } catch {
      failed.push("workers-ai");
    }
  }
  throw new Error(`no_provider_available:${failed.join(",")}`);
}

async function callGroq(env, messages, fetchImpl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const model = env.GROQ_MODEL || "llama-3.1-8b-instant";
    const groqOptions = model.startsWith("openai/gpt-oss")
      ? { reasoning_effort: "low" }
      : {};
    const r = await fetchImpl("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0,
        max_completion_tokens: GROQ_MAX_COMPLETION_TOKENS,
        response_format: { type: "json_object" },
        ...groqOptions,
      }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error("groq_status_" + r.status);
    const text = (await r.json())?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || text.length > MAX_RESPONSE_CHARS) throw new Error("groq_shape");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function callWorkersAI(env, messages) {
  const run = env.AI.run(env.WORKERS_AI_MODEL || "@cf/meta/llama-3.1-8b-instruct", {
    messages,
    temperature: 0,
    max_tokens: MAX_OUTPUT_TOKENS,
  });
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error("workers_ai_timeout")), 25000));
  const out = await Promise.race([run, timeout]);
  const text = out?.response;
  if (typeof text !== "string" || text.length > MAX_RESPONSE_CHARS) throw new Error("workers_ai_shape");
  return text;
}
