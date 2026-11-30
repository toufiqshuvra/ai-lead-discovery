import { describe, expect, it, vi } from "vitest";
import { getDeduplicationKey, mapApiOutcome, normalizePublicRecord, processResearchJob } from "./processor.mjs";

const job = { id: "job-1", source_id: "source-1", workspace_id: "workspace-1" };
const source = { id: "source-1", site: "hacker-news", operation: "searchByDate", arguments: { query: "cloud" }, enabled: true, provider: "api_anything" };
const record = { objectID: "abc", title: "Cloud project", company: "Example", description: "Public opportunity", url: "https://example.test/1", api_key: "not retained" };

function repository(overrides = {}) {
  return {
    getSource: vi.fn().mockResolvedValue(source),
    getCategories: vi.fn().mockResolvedValue([{ id: "cat-1", name: "Cloud" }]),
    getWorkspaceSettings: vi.fn().mockResolvedValue({ ai_classification_criteria: "Prioritize funded projects.", archived_at: null }),
    isWorkspaceActive: vi.fn().mockResolvedValue(true),
    upsertOpportunities: vi.fn().mockResolvedValue(1),
    saveResearchOpportunity: vi.fn().mockResolvedValue(true),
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

  it("normalizes researcher and funding metadata and creates stable cross-source identities", () => {
    const normalized = normalizePublicRecord({
      ...record,
      doi: "https://doi.org/10.1000/Example",
      research_metadata: {
        provider: "Europe PMC",
        researchers: ["Researcher One"],
        institution: "Example University",
        funding: ["Grant 42"],
        publication: { doi: "10.1000/Example", journal: "Journal" },
      },
    }, "source-1");

    expect(normalized.external_id).toBe("10.1000/example");
    expect(normalized.company).toBe("Example");
    expect(normalized.research_metadata).toMatchObject({
      provider: "Europe PMC",
      researchers: ["Researcher One"],
      institution: "Example University",
      funding: ["Grant 42"],
    });
    expect(getDeduplicationKey(normalized, "source-1")).toBe("doi:10.1000/example");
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
    expect(apiCall).toHaveBeenCalledWith("hacker-news", "searchByDate", { query: "cloud" }, { maxTier: 1, callOnly: true });
    expect(classify).toHaveBeenCalledTimes(1);
    expect(classify).toHaveBeenCalledWith(expect.any(Object), expect.any(Array), "Prioritize funded projects.");
    expect(repo.saveResearchOpportunity).toHaveBeenCalledTimes(1);
    expect(repo.saveResearchOpportunity.mock.calls[0][0].outreach_draft).toBe("Hello.");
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

  it("does not start collection for an archived workspace", async () => {
    const repo = repository({
      getWorkspaceSettings: vi.fn().mockResolvedValue({ archived_at: "2026-12-01T00:00:00Z" }),
    });
    const apiCall = vi.fn();
    const result = await processResearchJob({ job, repository: repo, apiCall, classify: vi.fn() });
    expect(result.status).toBe("blocked");
    expect(repo.getSource).not.toHaveBeenCalled();
    expect(apiCall).not.toHaveBeenCalled();
  });

  it("stops a running job if the workspace is archived before classification completes", async () => {
    const repo = repository({
      isWorkspaceActive: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false),
    });
    const result = await processResearchJob({
      job,
      repository: repo,
      apiCall: vi.fn().mockResolvedValue({ ok: true, class: "ok", data: [record] }),
      classify: vi.fn().mockResolvedValue({ category_id: null, classification: "Other", score: 0, explanation: "", outreach_draft: "" }),
    });
    expect(result.status).toBe("blocked");
    expect(repo.saveResearchOpportunity).not.toHaveBeenCalled();
  });

  it("fails closed when stored source arguments contain credential-like keys", async () => {
    const repo = repository({ getSource: vi.fn().mockResolvedValue({ ...source, arguments: { nested: { token: "secret" } } }) });
    const apiCall = vi.fn();
    const result = await processResearchJob({ job, repository: repo, apiCall, classify: vi.fn() });
    expect(result.status).toBe("failed");
    expect(apiCall).not.toHaveBeenCalled();
  });

  it("rejects uninstalled or schema-invalid API Anything reads before sending a request", async () => {
    const repo = repository();
    const apiCall = vi.fn();
    const result = await processResearchJob({
      job,
      repository: repo,
      apiCall,
      classify: vi.fn(),
      catalog: { get: () => undefined, shortlist: () => [] },
    });

    expect(result.status).toBe("failed");
    expect(apiCall).not.toHaveBeenCalled();
    expect(repo.finishJob).toHaveBeenCalledWith("job-1", expect.objectContaining({
      status: "failed",
      result_reason: expect.stringContaining("not installed or supported"),
    }));
  });

  it("captures classifier failures as explicit failed jobs", async () => {
    const repo = repository();
    const result = await processResearchJob({
      job, repository: repo,
      apiCall: vi.fn().mockResolvedValue({ ok: true, class: "ok", data: [record] }),
      classify: vi.fn().mockRejectedValue(new Error("provider unavailable")),
    });
    expect(result.status).toBe("failed");
    expect(repo.finishJob).toHaveBeenCalledWith("job-1", expect.objectContaining({ status: "failed", result_reason: "provider unavailable", records_found: 1, records_added: 0 }));
  });

  it("keeps successfully saved leads and accurate progress if later classification fails", async () => {
    const repo = repository();
    const classify = vi.fn()
      .mockResolvedValueOnce({ category_id: "cat-1", classification: "Cloud", score: 88, explanation: "Fits.", outreach_draft: "Hello." })
      .mockRejectedValueOnce(new Error("Gemini quota exhausted"));
    const result = await processResearchJob({
      job,
      repository: repo,
      apiCall: vi.fn().mockResolvedValue({ ok: true, class: "ok", data: [record, { ...record, objectID: "second" }] }),
      classify,
    });
    expect(repo.saveResearchOpportunity).toHaveBeenCalledTimes(1);
    expect(repo.finishJob).toHaveBeenCalledWith("job-1", expect.objectContaining({
      status: "failed",
      records_found: 2,
      records_added: 1,
      result_reason: "Gemini quota exhausted",
    }));
    expect(result).toMatchObject({ status: "failed", recordsFound: 2, recordsAdded: 1 });
  });

  it("runs official public API integrations through their fixed provider adapter", async () => {
    const repo = repository({ getSource: vi.fn().mockResolvedValue({ ...source, provider: "europe_pmc" }) });
    const researchProvider = vi.fn().mockResolvedValue([{
      id: "10.1000/example",
      title: "Public research",
      url: "https://doi.org/10.1000/example",
      research_metadata: { provider: "Europe PMC", researchers: ["Author"], institution: "University" },
    }]);
    const result = await processResearchJob({
      job,
      repository: repo,
      apiCall: vi.fn(),
      researchProvider,
      classify: vi.fn().mockResolvedValue({ category_id: "cat-1", classification: "Research", score: 90, explanation: "Fits.", outreach_draft: "" }),
    });
    expect(researchProvider).toHaveBeenCalledWith("europe_pmc", source.arguments);
    expect(repo.saveResearchOpportunity.mock.calls[0][0].research_metadata).toMatchObject({ institution: "University" });
    expect(result.status).toBe("completed");
  });

  it("plans a multi-source topic search, deduplicates results, and stores leads and articles", async () => {
    const repo = repository();
    const researchProvider = vi.fn()
      .mockResolvedValueOnce([{
        title: "Funded university project",
        description: "A public grant award",
        url: "https://reporter.nih.gov/project/one",
        id: "award-one",
        research_metadata: { provider: "NIH RePORTER", institution: "Example University", funding: ["Award"] },
      }])
      .mockResolvedValueOnce([
        {
          title: "Digital health study",
          description: "University-led clinical research",
          doi: "10.1000/digital-health",
          url: "https://doi.org/10.1000/digital-health",
          research_metadata: { provider: "Europe PMC", institution: "Example University" },
        },
        {
          title: "Duplicate funded project",
          description: "Same project from another API",
          url: "https://reporter.nih.gov/project/one",
          id: "another-id",
          research_metadata: { provider: "Crossref" },
        },
      ]);
    const planResearch = vi.fn().mockResolvedValue({
      keywords: ["digital health", "university grants"],
      intent_summary: "Research topic",
      sources: [
        { id: "provider:nih_reporter", arguments: { query: "digital health", limit: 20 }, reason: "Official grants" },
        { id: "provider:europe_pmc", arguments: { query: "digital health", limit: 20 }, reason: "Research publications" },
      ],
    });
    const classifyRecords = vi.fn().mockResolvedValue([
      { category_id: "cat-1", classification: "Grant", record_type: "lead", score: 88, summary: "A funded research project.", explanation: "Fits.", outreach_draft: "Hello." },
      { category_id: "cat-1", classification: "Research", record_type: "article", score: 84, summary: "A digital health study.", explanation: "Relevant.", outreach_draft: "" },
    ]);

    const result = await processResearchJob({
      job: { ...job, source_id: null, search_query: "university grants for digital health" },
      repository: repo,
      apiCall: vi.fn(),
      classify: vi.fn(),
      classifyRecords,
      planResearch,
      catalog: { shortlist: () => [], get: () => undefined },
      researchProvider,
    });

    expect(planResearch).toHaveBeenCalledWith(
      "university grants for digital health",
      expect.any(Array),
      expect.arrayContaining([expect.objectContaining({ id: "provider:nih_reporter" })]),
    );
    expect(researchProvider).toHaveBeenCalledTimes(2);
    expect(classifyRecords).toHaveBeenCalledTimes(1);
    expect(repo.saveResearchOpportunity).toHaveBeenCalledTimes(2);
    expect(repo.saveResearchOpportunity.mock.calls.map(([row]) => row.record_type)).toEqual(["lead", "article"]);
    expect(repo.saveResearchOpportunity.mock.calls.every(([row]) => row.source_id === null)).toBe(true);
    expect(repo.finishJob).toHaveBeenCalledWith("job-1", expect.objectContaining({
      status: "completed",
      search_keywords: ["digital health", "university grants"],
      records_found: 2,
      records_added: 2,
    }));
    expect(result).toEqual({ status: "completed", recordsFound: 2, recordsAdded: 2 });
  });

  it("preserves partial query results and leaves failed source jobs retryable", async () => {
    const repo = repository();
    const classifyRecords = vi.fn().mockResolvedValue([{
      category_id: "cat-1",
      classification: "Grant",
      record_type: "lead",
      score: 90,
      summary: "Funded research.",
      explanation: "Relevant.",
      outreach_draft: "Hello.",
    }]);
    const result = await processResearchJob({
      job: { ...job, source_id: null, search_query: "digital health grant funding" },
      repository: repo,
      apiCall: vi.fn(),
      classify: vi.fn(),
      classifyRecords,
      planResearch: vi.fn().mockResolvedValue({
        keywords: ["digital health"],
        sources: [
          { id: "provider:nih_reporter", arguments: { query: "digital health" }, reason: "Awards" },
          { id: "provider:crossref", arguments: { query: "digital health" }, reason: "Publications" },
        ],
      }),
      catalog: { shortlist: () => [], get: () => undefined },
      researchProvider: vi.fn()
        .mockResolvedValueOnce([record])
        .mockRejectedValueOnce(new Error("Crossref unavailable")),
    });

    expect(repo.saveResearchOpportunity).toHaveBeenCalledTimes(1);
    expect(repo.finishJob).toHaveBeenCalledWith("job-1", expect.objectContaining({
      status: "failed",
      result_class: "partial_research_failure",
      records_found: 1,
      records_added: 1,
      error_message: expect.stringContaining("Crossref unavailable"),
    }));
    expect(result).toMatchObject({ status: "failed", recordsFound: 1, recordsAdded: 1 });
  });
});
