import { describe, expect, it } from "vitest";
import { dedupeLeads, isLeadStatus, leadsToCsv, type LeadRecord } from "./lead-domain";

const lead = (overrides: Partial<LeadRecord> = {}): LeadRecord => ({
  id: "lead-1", workspace_id: "ws-1", source_id: "source-1", external_id: "x1",
  title: "Opportunity", company: "Example", description: "A project", url: "https://example.test/1",
  status: "new", category_id: null, ai_relevance_score: 80, ai_classification: "Cloud",
  ai_explanation: "Relevant", ai_summary: "", record_type: "lead",
  outreach_draft: null, research_metadata: null, discovered_at: "2026-01-01T00:00:00Z",
  ...overrides,
});

describe("lead domain", () => {
  it("accepts only known lead statuses", () => {
    expect(isLeadStatus("qualified")).toBe(true);
    expect(isLeadStatus("sent")).toBe(false);
  });

  it("deduplicates source records by source and external identifier", () => {
    expect(dedupeLeads([lead(), lead({ id: "lead-2", external_id: " X1 " })])).toHaveLength(1);
    expect(dedupeLeads([lead(), lead({ source_id: "source-2" })])).toHaveLength(2);
  });

  it("exports quoted CSV cells and neutralizes spreadsheet formulas", () => {
    const csv = leadsToCsv([lead({ title: '=IMPORTXML("bad")', company: 'Acme, "Inc."' })]);
    expect(csv).toContain(`"'=IMPORTXML(""bad"")"`);
    expect(csv).toContain(`"Acme, ""Inc."""`);
  });

  it("exports duplicate-safe rows with stable headers", () => {
    const csv = leadsToCsv([lead(), lead({ id: "lead-2" })]);
    expect(csv.split("\r\n")).toHaveLength(2);
    expect(csv.split("\r\n")[0]).toContain('"title"');
  });
});
