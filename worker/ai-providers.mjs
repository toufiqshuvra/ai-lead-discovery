
const PROVIDERS = {
  groq: {
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    model: "openai/gpt-oss-20b",
  },
  gemini: {
    endpoint:
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    model: "gemini-3.1-flash-lite",
  },
  openai: {
    endpoint: "https://api.openai.com/v1/chat/completions",
    model: "gpt-4o-mini",
  },
};

// Prevent configured API credentials from appearing in error logs.
function sanitizeMessage(value, providers = []) {
  let message = String(value ?? "");

  for (const provider of providers) {
    if (provider.key) {
      message = message.split(provider.key).join("[REDACTED]");
    }
  }

  return message
    .replace(/Bearer\s+[^\s"',;]+/gi, "Bearer [REDACTED]")
    .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]")
    .slice(0, 1000);
}

// Normalize HTTP status codes from different error formats.
function getErrorStatus(error) {
  const status = Number(
    error?.status ??
      error?.statusCode ??
      error?.response?.status
  );

  return Number.isInteger(status) &&
    status >= 400 &&
    status <= 599
    ? status
    : undefined;
}

// Identify the actual failure category.
function getErrorCategory(error, status, stage) {
  if (stage === "response_parsing") {
    return "response_parsing_error";
  }

  if (status === 429) return "rate_limited";
  if (status === 401) return "authentication_error";
  if (status === 403) return "permission_error";
  if (status === 404) return "model_or_endpoint_error";
  if (status === 400 || status === 422) {
    return "invalid_request";
  }

  if (
    status === 408 ||
    error?.name === "AbortError" ||
    error?.name === "TimeoutError" ||
    /timeout|timed out/i.test(error?.message ?? "")
  ) {
    return "timeout";
  }

  if (status >= 500) return "provider_server_error";

  if (
    error?.name === "TypeError" ||
    /fetch failed|network|ECONNRESET|ENOTFOUND/i.test(
      error?.message ?? ""
    )
  ) {
    return "network_error";
  }

  return "unknown_error";
}

export function configuredProviders(env = process.env) {
  const primary = env.AI_PRIMARY_PROVIDER || "groq";

  const fallback =
    env.AI_FALLBACK_ENABLED === "false"
      ? []
      : (env.AI_FALLBACK_PROVIDERS ?? "gemini")
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean);

  const names = [...new Set([primary, ...fallback])];
  const providers = [];

  for (const name of names) {
    if (!Object.hasOwn(PROVIDERS, name)) {
      throw new Error(`Unsupported AI provider: ${name}`);
    }

    if (
      name === "openai" &&
      env.AI_ALLOW_PAID_PROVIDERS !== "true"
    ) {
      if (name === primary) {
        throw new Error(
          "OpenAI requires AI_ALLOW_PAID_PROVIDERS=true."
        );
      }

      continue;
    }

    const prefix = name.toUpperCase();
    const spec = PROVIDERS[name];

    const key = env[`${prefix}_API_KEY`]?.trim();

    if (!key) continue;

    const base = env[`${prefix}_BASE_URL`];

    if (
      base &&
      `${base.replace(/\/+$/, "")}/chat/completions` !==
        spec.endpoint
    ) {
      throw new Error(
        `${prefix}_BASE_URL must match the approved provider endpoint.`
      );
    }

    // Prevent accidental reuse of Groq credentials for OpenAI.
    if (name === "openai" && key.startsWith("gsk_")) {
      throw new Error(
        "Use GROQ_API_KEY for Groq credentials."
      );
    }

    const intervalMs = Number(
      env[`${prefix}_REQUEST_INTERVAL_MS`] ||
        env.AI_REQUEST_INTERVAL_MS ||
        10000
    );

    if (
      !Number.isInteger(intervalMs) ||
      intervalMs < 6000
    ) {
      throw new Error(
        `${prefix} request interval must be at least 6000ms.`
      );
    }

    providers.push({
      name,
      endpoint: spec.endpoint,
      model: env[`${prefix}_MODEL`] || spec.model,
      key,
      intervalMs,
    });
  }

  if (!providers.length) {
    throw new Error(
      "No enabled AI provider has an API key. Configure GROQ_API_KEY or GEMINI_API_KEY."
    );
  }

  return providers;
}

export function createProviderRouter({
  providers,
  createRequester,
  now = Date.now,
  sleep,
  fetchImpl = fetch,
  maxRetries = 3,
  cooldownMs = 60000,
}) {
  if (
    !Number.isInteger(cooldownMs) ||
    cooldownMs < 6000
  ) {
    throw new Error(
      "AI_PROVIDER_COOLDOWN_MS must be at least 6000."
    );
  }

  const states = providers.map((provider) => ({
    ...provider,

    until: 0,
    disabled: false,

    // Track the actual reason a provider became unavailable.
    lastStatus: undefined,
    lastCategory: undefined,
    lastError: undefined,

    request: createRequester({
      intervalMs: provider.intervalMs,
      maxRetries,
      now,
      sleep,
      fetchImpl,
      providerName: provider.name,
      stopOnRateLimit: true,
    }),
  }));

  const available = () =>
    states.some(
      (state) =>
        !state.disabled && state.until <= now()
    );

  async function complete(
    systemPrompt,
    input,
    maxTokens,
    parse
  ) {
    for (const state of states) {
      if (state.disabled || state.until > now()) {
        continue;
      }

      const startedAt = now();

      let stage = "request_preparation";
      let result;
      let inputChars = 0;

      try {
        const serializedInput = JSON.stringify(input);

        inputChars =
          String(systemPrompt ?? "").length +
          String(serializedInput ?? "").length;

        const requestBody = {
          model: state.model,
          temperature: 0.1,

          ...(state.name === "groq"
            ? {
                max_completion_tokens: maxTokens,
                reasoning_effort: "low",
              }
            : {
                max_tokens: maxTokens,
              }),

          response_format: {
            type: "json_object",
          },

          messages: [
            {
              role: "system",
              content: systemPrompt,
            },
            {
              role: "user",
              content: serializedInput,
            },
          ],
        };

        console.info("[AI] Request started", {
          provider: state.name,
          model: state.model,
          inputChars,
          maxOutputTokens: maxTokens,
          timeoutMs: 45000,
        });

        stage = "api_request";

        result = await state.request(state.endpoint, {
          method: "POST",
          redirect: "error",

          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${state.key}`,
          },

          timeoutMs: 45000,

          body: JSON.stringify(requestBody),
        });

        stage = "response_parsing";

        const value = await parse(result);

        // Clear previous failure information after success.
        state.until = 0;
        state.lastStatus = undefined;
        state.lastCategory = undefined;
        state.lastError = undefined;

        console.info(
          `[AI] ${state.name} completed a request.`,
          {
            model: state.model,
            durationMs: now() - startedAt,
            inputChars,

            promptTokens:
              result?.usage?.prompt_tokens ?? null,

            completionTokens:
              result?.usage?.completion_tokens ?? null,

            totalTokens:
              result?.usage?.total_tokens ?? null,

            finishReason:
              result?.choices?.[0]?.finish_reason ?? null,
          }
        );

        return value;
      } catch (error) {
        const status = getErrorStatus(error);

        const category = getErrorCategory(
          error,
          status,
          stage
        );

        const message = sanitizeMessage(
          error?.message ?? error,
          providers
        );

        state.lastStatus = status;
        state.lastCategory = category;
        state.lastError = message;

        if ([401, 403, 404].includes(status)) {
          // Authentication, permission and model errors
          // require configuration repair.
          state.disabled = true;
        } else {
          const raw =
            error?.retryAfter ??
            error?.response?.headers?.get?.("retry-after");

          const seconds =
            raw == null || raw === ""
              ? NaN
              : Number(raw);

          const retryMs = Number.isFinite(seconds)
            ? seconds * 1000
            : Date.parse(raw) - now();

          // Retain the original conservative quota cooldown.
          const fallbackCooldown =
            status === 429 ? 3600000 : 0;

          state.until =
            now() +
            Math.max(
              cooldownMs,
              Number.isFinite(retryMs)
                ? retryMs
                : fallbackCooldown
            );
        }

        console.warn("[AI] Provider failed", {
          provider: state.name,
          model: state.model,

          stage,
          category,

          status: status ?? null,

          name: sanitizeMessage(
            error?.name ?? "Error",
            providers
          ),

          message,

          code: sanitizeMessage(
            error?.code ?? "",
            providers
          ) || null,

          causeCode: sanitizeMessage(
            error?.cause?.code ?? "",
            providers
          ) || null,

          retryAfter: sanitizeMessage(
            error?.retryAfter ?? "",
            providers
          ) || null,

          durationMs: now() - startedAt,
          inputChars,
          maxOutputTokens: maxTokens,

          finishReason:
            result?.choices?.[0]?.finish_reason ?? null,

          totalTokens:
            result?.usage?.total_tokens ?? null,

          disabled: state.disabled,

          cooldownRemainingMs: state.disabled
            ? null
            : Math.max(0, state.until - now()),
        });

        console.warn(
          `[AI] ${state.name} unavailable; trying next configured provider.`
        );
      }
    }

    // A normal cooldown must not automatically become HTTP 429.
    const activeStates = states.filter(
      (state) => !state.disabled
    );

    const allActiveProvidersRateLimited =
      activeStates.length > 0 &&
      activeStates.every(
        (state) =>
          state.lastStatus === 429 &&
          state.until > now()
      );

    const failures = states.map((state) => ({
      provider: state.name,
      model: state.model,
      status: state.lastStatus ?? null,
      category: state.lastCategory ?? "unavailable",
      message: state.lastError ?? null,
      disabled: state.disabled,
    }));

    const failureSummary = failures
      .map(
        (failure) =>
          `${failure.provider}: ${failure.category}` +
          (failure.status
            ? ` (HTTP ${failure.status})`
            : "") +
          (failure.message
            ? ` - ${failure.message}`
            : "")
      )
      .join("; ");

    const error = new Error(
      allActiveProvidersRateLimited
        ? `No configured AI provider is currently available. Rate limit exceeded. ${failureSummary}`
        : `No configured AI provider is currently available. ${failureSummary}`
    );

    error.status = allActiveProvidersRateLimited
      ? 429
      : 503;

    error.code = allActiveProvidersRateLimited
      ? "AI_RATE_LIMITED"
      : "AI_PROVIDERS_UNAVAILABLE";

    error.providerFailures = failures;

    console.error("[AI] All providers unavailable", {
      status: error.status,
      code: error.code,
      failures,
    });

    throw error;
  }

  return {
    complete,
    available,
  };
}
