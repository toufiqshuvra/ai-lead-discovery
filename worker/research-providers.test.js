import { describe, expect, it, vi } from "vitest";
import { ResearchProviderError, searchResearchProvider } from "./research-providers.mjs";

function apiResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => payload,
  };
}

describe("official public research APIs", () => {
  it("searches NIH RePORTER v2 and normalizes award and investigator metadata", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(apiResponse({
      results: [{
        project_num: "R01-123",
        project_title: "Digital health study",
        abstract_text: "A university research project.",
        org_name: "Example University",
        principal_investigators: [{ full_name: "Alex Researcher" }],
        award_amount: 250000,
        fiscal_year: 2026,
        project_start_date: "2026-01-01",
      }],
    }));

    const records = await searchResearchProvider("nih_reporter", {
      query: "digital health",
      affiliation: "Example University",
    }, { fetchImpl });

    expect(String(fetchImpl.mock.calls[0][0])).toBe("https://api.reporter.nih.gov/v2/projects/search");
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.criteria.advanced_text_search.search_text).toBe("digital health Example University");
    expect(records[0]).toMatchObject({
      external_id: "R01-123",
      company: "Example University",
      research_metadata: { researchers: ["Alex Researcher"], funding: ["Award amount: 250000", "Fiscal year: 2026"] },
    });
  });

  it("supports bounded NIH fiscal-year filtering", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(apiResponse({ results: [] }));
    await searchResearchProvider("nih_reporter", {
      query: "digital health",
      fiscal_years: [2025, 2026],
    }, { fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).criteria.fiscal_years).toEqual([2025, 2026]);
  });

  it("uses Europe PMC REST search and extracts DOI, authors, affiliations, and grant details", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(apiResponse({
      resultList: { result: [{
        id: "123", doi: "10.1000/example", pmid: "12345", title: "University publication",
        abstractText: "Abstract", journalTitle: "Example Journal", pubYear: "2025",
        authorList: { author: [{ fullName: "Research Author", authorAffiliationDetailsList: { authorAffiliation: [{ affiliation: "Example University" }] } }] },
        grantList: { grant: [{ grantAgency: "NIH", grantId: "R01" }] },
      }] },
    }));

    const records = await searchResearchProvider("europe_pmc", { query: "digital health", affiliation: "Example University" }, { fetchImpl });

    expect(String(fetchImpl.mock.calls[0][0])).toContain("https://www.ebi.ac.uk/europepmc/webservices/rest/search?");
    expect(records[0].research_metadata).toMatchObject({
      researchers: ["Research Author"],
      institution: "Example University",
      funding: ["NIH R01"],
      publication: { doi: "10.1000/example", journal: "Example Journal" },
    });
  });

  it("uses ClinicalTrials.gov API v2 and retains sponsor and investigator information", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(apiResponse({
      studies: [{
        protocolSection: {
          identificationModule: { nctId: "NCT01234567", briefTitle: "Clinical intervention" },
          descriptionModule: { briefSummary: "Public clinical research." },
          sponsorCollaboratorsModule: { leadSponsor: { name: "Example University" } },
          contactsLocationsModule: { centralContacts: [{ name: "Study Contact" }] },
          statusModule: { overallStatus: "RECRUITING" },
        },
      }],
    }));

    const records = await searchResearchProvider("clinical_trials", { query: "digital health", affiliation: "Example University" }, { fetchImpl });

    expect(String(fetchImpl.mock.calls[0][0])).toContain("https://clinicaltrials.gov/api/v2/studies?");
    expect(records[0]).toMatchObject({
      external_id: "NCT01234567",
      url: "https://clinicaltrials.gov/study/NCT01234567",
      research_metadata: { researchers: ["Study Contact"], institution: "Example University" },
    });
  });

  it("uses Crossref works API and normalizes DOI, publication, author affiliation, and funder", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(apiResponse({
      message: { items: [{
        DOI: "10.5555/work-1", title: ["University research"], URL: "https://doi.org/10.5555/work-1",
        author: [{ given: "Taylor", family: "Writer", affiliation: [{ name: "Example University" }] }],
        funder: [{ name: "Research Council", award: ["Grant 7"] }],
        "container-title": ["Journal of Research"], type: "journal-article",
        published: { "date-parts": [[2026, 2, 1]] },
      }] },
    }));

    const records = await searchResearchProvider("crossref", { query: "university research" }, { fetchImpl });

    expect(String(fetchImpl.mock.calls[0][0])).toContain("https://api.crossref.org/works?");
    expect(String(fetchImpl.mock.calls[0][0])).not.toContain("affiliation");
    expect(records[0]).toMatchObject({
      doi: "10.5555/work-1",
      research_metadata: {
        researchers: ["Taylor Writer"],
        institution: "Example University",
        funding: ["Research Council — Grant 7"],
        publication: { journal: "Journal of Research", type: "journal-article" },
      },
    });
  });

  it("uses the official Grants.gov search endpoint and normalizes posted opportunities", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(apiResponse({
      data: {
        oppHits: [{
          id: "357074",
          number: "PAR-25-167",
          title: "Cancer research grant",
          agency: "National Institutes of Health",
          agencyCode: "HHS-NIH11",
          openDate: "11/12/2024",
          closeDate: "01/07/2027",
          oppStatus: "posted",
        }],
      },
    }));

    const records = await searchResearchProvider("grants_gov", {
      query: "cancer survivorship",
      status: "posted",
      limit: 1,
    }, { fetchImpl });

    expect(String(fetchImpl.mock.calls[0][0])).toBe("https://api.grants.gov/v1/api/search2");
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({
      keyword: "cancer survivorship",
      rows: 1,
      startRecordNum: 0,
      oppStatuses: "posted",
    });
    expect(records[0]).toMatchObject({
      external_id: "357074",
      title: "Cancer research grant",
      url: "https://www.grants.gov/search-results-detail/357074",
      research_metadata: {
        provider: "Grants.gov",
        institution: "National Institutes of Health",
        publication: { opportunity_number: "PAR-25-167", status: "posted" },
      },
    });
  });

  it("reports the failing public API host and socket code without leaking request data", async () => {
    const networkError = new TypeError("fetch failed");
    networkError.cause = { code: "ETIMEDOUT" };
    const fetchImpl = vi.fn().mockRejectedValue(networkError);

    await expect(searchResearchProvider("nih_reporter", { query: "private query string" }, { fetchImpl }))
      .rejects.toMatchObject({
        message: "Unable to connect to api.reporter.nih.gov (ETIMEDOUT).",
        status: 0,
      });
  });

  it("does not conceal public API rate limiting", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(apiResponse({}, 429));

    await expect(searchResearchProvider("crossref", { query: "research" }, { fetchImpl }))
      .rejects.toBeInstanceOf(ResearchProviderError);
    await expect(searchResearchProvider("nih_reporter", { query: "research" }, { fetchImpl }))
      .rejects.toMatchObject({ status: 429 });
  });
});
