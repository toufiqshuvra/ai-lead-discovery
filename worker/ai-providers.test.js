import { describe, expect, it, vi } from "vitest";
import { configuredProviders } from "./ai-providers.mjs";
import { createAIClient } from "./ai.mjs";

const env = { GROQ_API_KEY: "groq-test", GEMINI_API_KEY: "gemini-test", AI_MAX_RETRIES: "0" };
const plan = { sources: [], keywords: [], intent_summary: "Test" };
const response = (status, value, retryAfter = null) => ({ ok: status === 200, status, headers: { get: () => retryAfter }, json: async () => value });
const success = () => response(200, { choices: [{ message: { content: JSON.stringify(plan) } }] });

describe("AI providers", () => {
  it("keeps provider credentials separate and disables paid OpenAI by default", () => {
    expect(configuredProviders({ ...env, OPENAI_API_KEY: "paid", AI_FALLBACK_PROVIDERS: "gemini,openai" }).map((p) => p.name)).toEqual(["groq", "gemini"]);
    expect(() => configuredProviders({ ...env, GROQ_BASE_URL: "https://unknown.example/v1" })).toThrow(/approved/);
    expect(() => configuredProviders({ ...env, AI_PRIMARY_PROVIDER: "openai" })).toThrow(/requires/);
  });
  it("falls back on quota limits without sending the wrong key", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(429, {}, "120")).mockResolvedValue(success());
    const ai = createAIClient({ env, fetchImpl, now: () => 0, sleep: async () => {} });
    await expect(ai.planResearch("test", [], [])).resolves.toEqual(plan);
    expect(fetchImpl.mock.calls[0][0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe("Bearer groq-test");
    expect(fetchImpl.mock.calls[1][0]).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(fetchImpl.mock.calls[1][1].headers.Authorization).toBe("Bearer gemini-test");
    await ai.planResearch("test", [], []);
    expect(fetchImpl.mock.calls[2][0]).toContain("googleapis.com");
  });
  it("falls back on invalid JSON", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { choices: [{ message: { content: "invalid" } }] })).mockResolvedValueOnce(success());
    await expect(createAIClient({ env, fetchImpl }).planResearch("test", [], [])).resolves.toEqual(plan);
  });
  it("preserves quota cooldown and reports no available provider", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(429, {}));
    const ai = createAIClient({ env, fetchImpl, now: () => 0 });
    await expect(ai.planResearch("test", [], [])).rejects.toMatchObject({ status: 429 });
    expect(ai.available()).toBe(false);
    await expect(ai.planResearch("test", [], [])).rejects.toMatchObject({ status: 429 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
