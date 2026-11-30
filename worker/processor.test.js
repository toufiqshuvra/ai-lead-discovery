import { describe, expect, it, vi } from "vitest";
import { mapApiOutcome, normalizePublicRecord, processResearchJob } from "./processor.mjs";

const job = { id: "job-1", source_id: "source-1", workspace_id: "workspace-1" };
const source = { id: "source-1", site: "hacker-news", operation: "searchByDate", arguments: { query: "cloud" }, enabled: true };
const record = { objectID: "abc", title: "Cloud project", company: "Example", description: "Public opportunity", url: "https://example.test/1", api_key: "not retained" };

function repository(overrides = {}) {
  return {
    getSource: vi.fn().mockResolvedValue(source),
    getCategories: vi.fn().mockResolvedValue([{ id: "cat-1", name: "Cloud" }]),
    upsertOpportunities: vi.fn().mockResolvedValue(1),
    finishJob: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("API Anything worker boundary", () => {
  it("only normalizes bounded public fields and removes credential-like keys", () => {
    const normalized = normalizePublicRecord(record, "source-1");
    expect(normalized.external_id).toBe("abc");
    expect(normalized.url).toBe("https://example.test/1");
    expect(normalized.raw_record.api_key).toBeUndefined();
  });

  it.each([
    ["blocked", "blocked"],
    ["rate", "rate_limited"],
    ["pending", "pending"],
    ["timeout", "failed"],
  ])("maps %s into a recorded non-retry outcome", (resultClass, expected) => {
    expect(mapApiOutcome({ ok: false, class: resultClass }).status).toBe(expected);
  });

  it("calls the documented site operation read-only and records successful unique leads", async () => {
    const repo = repository();
    const apiCall = vi.fn().mockResolvedValue({ ok: true, class: "ok", tier: 1, ms: 30, data: [record, record] });
    const classify = vi.fn().mockResolvedValue({ category_id: "cat-1", classification: "Cloud", score: 88, explanation: "Fits.", outreach_draft: "Hello." });
    const result = await processResearchJob({ job, repository: repo, apiCall, classify });
    expect(apiCall).toHaveBeenCalledWith("hacker-news", "searchByDate", { query: "cloud" }, { maxTier: 1 });
    expect(classify).toHaveBeenCalledTimes(1);
    expect(repo.upsertOpportunities).toHaveBeenCalledTimes(1);
    expect(repo.upsertOpportunities.mock.calls[0][0][0].outreach_draft).toBe("Hello.");
    expect(repo.finishJob).toHaveBeenCalledWith("job-1", expect.objectContaining({ status: "completed", records_found: 1, records_added: 1 }));
    expect(result).toEqual({ status: "completed", recordsFound: 1, recordsAdded: 1 });
  });

  it.each([
    ["blocked", "blocked"],
    ["rate", "rate_limited"],
    ["pending", "pending"],
    ["error", "failed"],
  ])("records the %s result without retrying or attempting an alternate route", async (resultClass, expected) => {
    const repo = repository();
    const apiCall = vi.fn().mockResolvedValue({ ok: false, class: resultClass, reason: "Source response" });
    const result = await processResearchJob({ job, repository: repo, apiCall, classify: vi.fn() });
    expect(result.status).toBe(expected);
    expect(repo.finishJob).toHaveBeenCalledWith("job-1", expect.objectContaining({ status: expected, result_class: resultClass }));
    expect(repo.getCategories).not.toHaveBeenCalled();
  });

  it("does not call API Anything for a disabled source", async () => {
    const repo = repository({ getSource: vi.fn().mockResolvedValue({ ...source, enabled: false }) });
    const apiCall = vi.fn();
    const result = await processResearchJob({ job, repository: repo, apiCall, classify: vi.fn() });
    expect(result.status).toBe("blocked");
    expect(apiCall).not.toHaveBeenCalled();
  });

  it("fails closed when stored source arguments contain credential-like keys", async () => {
    const repo = repository({ getSource: vi.fn().mockResolvedValue({ ...source, arguments: { nested: { token: "secret" } } }) });
    const apiCall = vi.fn();
    const result = await processResearchJob({ job, repository: repo, apiCall, classify: vi.fn() });
    expect(result.status).toBe("failed");
    expect(apiCall).not.toHaveBeenCalled();
  });

  it("captures classifier failures as explicit failed jobs", async () => {
    const repo = repository();
    const result = await processResearchJob({
      job, repository: repo,
      apiCall: vi.fn().mockResolvedValue({ ok: true, class: "ok", data: [record] }),
      classify: vi.fn().mockRejectedValue(new Error("provider unavailable")),
    });
    expect(result.status).toBe("failed");
    expect(repo.finishJob).toHaveBeenCalledWith("job-1", expect.objectContaining({ status: "failed", result_reason: "provider unavailable" }));
  });
});
