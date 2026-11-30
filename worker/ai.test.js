import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenAIClient, createRateLimitedRequester } from "./ai.mjs";

function response(status, payload, retryAfter = null) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => name.toLowerCase() === "retry-after" ? retryAfter : null },
    json: async () => payload,
  };
}

afterEach(() => vi.unstubAllEnvs());

describe("OpenAI request scheduling and research", () => {
  it("spaces concurrent API requests by at least the configured interval", async () => {
    let clock = 0;
    const waits = [];
    const fetchImpl = vi.fn().mockResolvedValue(response(200, { ok: true }));
    const request = createRateLimitedRequester({
      intervalMs: 6000,
      maxRetries: 0,
      fetchImpl,
      now: () => clock,
      sleep: async (ms) => { waits.push(ms); clock += ms; },
    });

    await Promise.all([request("https://example.test/a", {}), request("https://example.test/b", {})]);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([6000]);
  });

  it("honors Retry-After before retrying a temporary OpenAI response", async () => {
    let clock = 0;
    const waits = [];
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(429, { error: { message: "Quota" } }, "8"))
      .mockResolvedValueOnce(response(200, { ok: true }));
    const request = createRateLimitedRequester({
      intervalMs: 6000,
      maxRetries: 1,
      fetchImpl,
      now: () => clock,
      sleep: async (ms) => { waits.push(ms); clock += ms; },
    });

    await expect(request("https://example.test/chat", {})).resolves.toEqual({ ok: true });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([8000]);
  });

  it("plans from supplied candidates and rejects no planner-defined identifiers itself", async () => {
    const plan = {
      keywords: ["digital health", "university grants"],
      intent_summary: "Find research funding.",
      sources: [{
        id: "provider:grants_gov",
        arguments: { query: "digital health university", limit: 20 },
        reason: "Official grant listings.",
      }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(response(200, {
      choices: [{ message: { content: JSON.stringify(plan) } }],
    }));
    const ai = createOpenAIClient({
      apiKey: "test-key",
      fetchImpl,
      intervalMs: 6000,
      maxRetries: 0,
    });

    await expect(ai.planResearch("Find university digital health grants", [], [{
      id: "provider:grants_gov", kind: "provider", label: "Grants.gov",
      description: "Official grants.", params: { type: "object" },
    }])).resolves.toEqual(plan);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.openai.com/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer test-key" }),
      }),
    );
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).messages[1].content).toContain("Find university digital health grants");
  });

  it("returns structured lead and article classification fields", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(200, {
      choices: [{ message: { content: JSON.stringify({
        classifications: [{
          input_index: 0,
          record_type: "article",
          category_id: "category-1",
          classification: "Digital health",
          score: 91,
          summary: "A university-led digital health study.",
          explanation: "The study matches the workspace focus.",
          outreach_draft: "Must not become outreach.",
        }],
      }) } }],
    }));
    const ai = createOpenAIClient({ apiKey: "test-key", fetchImpl, intervalMs: 6000, maxRetries: 0 });

    const result = await ai.classifyRecords(
      [{ title: "Study", description: "Research", research_metadata: {} }],
      [{ id: "category-1", name: "Digital health", description: "", keywords: [] }],
      "Prefer university research.",
    );

    expect(result[0]).toMatchObject({
      record_type: "article",
      category_id: "category-1",
      score: 91,
      summary: "A university-led digital health study.",
      outreach_draft: "",
    });
    const requestBody = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(requestBody.messages[1].content).toContain("Prefer university research.");
    expect(requestBody.response_format).toEqual({ type: "json_object" });
  });

  it("rejects third-party endpoints so OpenAI credentials are never sent there", () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai/");
    expect(() => createOpenAIClient({ apiKey: "test-key" })).toThrow(/third-party endpoints/);
  });
});
