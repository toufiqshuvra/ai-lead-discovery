const PROVIDERS = {
  groq: { endpoint: "https://api.groq.com/openai/v1/chat/completions", model: "openai/gpt-oss-20b" },
  gemini: { endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", model: "gemini-3.1-flash-lite" },
  openai: { endpoint: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" },
};

export function configuredProviders(env = process.env) {
  const primary = env.AI_PRIMARY_PROVIDER || "groq";
  const fallback = env.AI_FALLBACK_ENABLED === "false" ? [] : (env.AI_FALLBACK_PROVIDERS ?? "gemini").split(",").map((name) => name.trim()).filter(Boolean);
  const names = [...new Set([primary, ...fallback])];
  const providers = [];
  for (const name of names) {
    if (!Object.hasOwn(PROVIDERS, name)) throw new Error(`Unsupported AI provider: ${name}`);
    if (name === "openai" && env.AI_ALLOW_PAID_PROVIDERS !== "true") {
      if (name === primary) throw new Error("OpenAI requires AI_ALLOW_PAID_PROVIDERS=true.");
      continue;
    }
    const prefix = name.toUpperCase();
    const spec = PROVIDERS[name];
    const key = env[`${prefix}_API_KEY`]?.trim();
    if (!key) continue;
    const base = env[`${prefix}_BASE_URL`];
    if (base && `${base.replace(/\/+$/, "")}/chat/completions` !== spec.endpoint) {
      throw new Error(`${prefix}_BASE_URL must match the approved provider endpoint.`);
    }
    // Catch accidentally reused credentials from the previous OpenAI-compatible setup.
    if (name === "openai" && key.startsWith("gsk_")) throw new Error("Use GROQ_API_KEY for Groq credentials.");
    const intervalMs = Number(env[`${prefix}_REQUEST_INTERVAL_MS`] || env.AI_REQUEST_INTERVAL_MS || 10000);
    if (!Number.isInteger(intervalMs) || intervalMs < 6000) throw new Error(`${prefix} request interval must be at least 6000ms.`);
    providers.push({ name, endpoint: spec.endpoint, model: env[`${prefix}_MODEL`] || spec.model, key, intervalMs });
  }
  if (!providers.length) throw new Error("No enabled AI provider has an API key. Configure GROQ_API_KEY or GEMINI_API_KEY.");
  return providers;
}

export function createProviderRouter({ providers, createRequester, now = Date.now, sleep, fetchImpl = fetch, maxRetries = 3, cooldownMs = 60000 }) {
  if (!Number.isInteger(cooldownMs) || cooldownMs < 6000) throw new Error("AI_PROVIDER_COOLDOWN_MS must be at least 6000.");
  const states = providers.map((provider) => ({
    ...provider, until: 0, disabled: false,
    request: createRequester({ intervalMs: provider.intervalMs, maxRetries, now, sleep, fetchImpl, providerName: provider.name, stopOnRateLimit: true }),
  }));
  const available = () => states.some((state) => !state.disabled && state.until <= now());
  async function complete(systemPrompt, input, maxTokens, parse) {
    let lastStatus;
    let quotaLimited = false;
    for (const state of states) {
      if (state.disabled || state.until > now()) continue;
      try {
        const result = await state.request(state.endpoint, {
          method: "POST", redirect: "error",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.key}` },
          timeoutMs: 45000,
          body: JSON.stringify({
            model: state.model,
            temperature: 0.1,
            ...(state.name === "groq" ? { max_completion_tokens: maxTokens, reasoning_effort: "low" } : { max_tokens: maxTokens }),
            response_format: { type: "json_object" },
            messages: [{ role: "system", content: systemPrompt }, { role: "user", content: JSON.stringify(input) }],
          }),
        });
        const value = parse(result);
        console.info(`[AI] ${state.name} completed a request.`);
        return value;
      } catch (error) {
        lastStatus = error.status;
        quotaLimited ||= error.status === 429;
        if ([401, 403, 404].includes(error.status)) state.disabled = true;
        else {
          const raw = error.retryAfter;
          const seconds = raw == null || raw === "" ? NaN : Number(raw);
          const retryMs = Number.isFinite(seconds) ? seconds * 1000 : (Date.parse(raw) - now());
          // A quota response without a reset hint gets a conservative one-hour cooldown.
          state.until = now() + Math.max(cooldownMs, Number.isFinite(retryMs) ? retryMs : (error.status === 429 ? 3600000 : 0));
        }
        console.warn(`[AI] ${state.name} unavailable (${error.status || error.name || "error"}); trying next configured provider.`);
      }
    }
    const error = new Error("No configured AI provider is currently available. Retry the research job after quota reset or configuration repair.");
    error.status = quotaLimited || states.some((state) => !state.disabled && state.until > now()) ? 429 : (lastStatus || 503);
    throw error;
  }
  return { complete, available };
}
