import { describe, expect, it } from "vitest";
import { scheduleInputSchema, sourceInputSchema } from "./source-schema";

const source = {
  workspace_id: "00000000-0000-4000-8000-000000000001",
  name: "Public company search",
  site: "hacker-news",
  operation: "searchByDate",
  arguments: { query: "cloud migration" },
};

describe("source configuration validation", () => {
  it("allows documented site-operation identifiers and plain JSON arguments", () => {
    expect(sourceInputSchema.safeParse(source).success).toBe(true);
  });
  it("accepts supported official public research providers", () => {
    for (const provider of ["nih_reporter", "europe_pmc", "clinical_trials", "crossref"]) {
      expect(sourceInputSchema.safeParse({
        ...source,
        provider,
        site: provider,
        operation: "search",
        arguments: { query: "digital health", affiliation: "Example University", limit: 25 },
      }).success).toBe(true);
    }
    expect(sourceInputSchema.safeParse({
      ...source,
      provider: "grants_gov",
      site: "grants_gov",
      operation: "search",
      arguments: { query: "cancer grants", status: "posted", limit: 10 },
    }).success).toBe(true);
    expect(sourceInputSchema.safeParse({ ...source, provider: "arbitrary_url" }).success).toBe(false);
    expect(sourceInputSchema.safeParse({
      ...source,
      provider: "crossref",
      site: "crossref",
      operation: "search",
      arguments: { query: "research", url: "https://attacker.example" },
    }).success).toBe(false);
  });
  it("validates provider-specific options without accepting unsupported keys", () => {
    expect(sourceInputSchema.safeParse({
      ...source,
      provider: "grants_gov",
      site: "grants_gov",
      operation: "search",
      arguments: { query: "grants", status: "not-a-status" },
    }).success).toBe(false);
    expect(sourceInputSchema.safeParse({
      ...source,
      provider: "nih_reporter",
      site: "nih_reporter",
      operation: "search",
      arguments: { query: "research", fiscal_years: [2025, 2026] },
    }).success).toBe(true);
    expect(sourceInputSchema.safeParse({
      ...source,
      provider: "europe_pmc",
      site: "europe_pmc",
      operation: "search",
      arguments: { query: "research", fiscal_years: [2025] },
    }).success).toBe(false);
  });
  it("does not accept URLs as sites or operations", () => {
    expect(sourceInputSchema.safeParse({ ...source, site: "https://example.test" }).success).toBe(false);
  });
  it("rejects credential-like arguments and unsupported JSON values", () => {
    expect(sourceInputSchema.safeParse({ ...source, arguments: { api_key: "secret" } }).success).toBe(false);
    expect(sourceInputSchema.safeParse({ ...source, arguments: { nested: { password: "value" } } }).success).toBe(false);
  });
  it("requires HTTPS terms and a minimum 15-minute cadence", () => {
    expect(sourceInputSchema.safeParse({ ...source, terms_url: "http://example.test/terms" }).success).toBe(false);
    expect(scheduleInputSchema.safeParse({ ...source, source_id: source.workspace_id, interval_minutes: 1 }).success).toBe(false);
  });
});
