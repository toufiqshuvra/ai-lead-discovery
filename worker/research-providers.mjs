import { nodeHttpsFetch } from "./network.mjs";

const MAX_RESULTS = 25;
const REQUEST_TIMEOUT_MS = 20000;
const USER_AGENT = "SignalDesk/1.1 (public research metadata; respectful API access)";

export class ResearchProviderError extends Error {
  constructor(message, { status = 0, retryAfter = null } = {}) {
    super(message);
    this.name = "ResearchProviderError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function boundedText(value, maxLength = 300) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function list(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function first(...values) {
  return values.find((value) => typeof value === "string" && value.trim()) ?? "";
}

function responseDateParts(value) {
  const dateParts = value?.date?.["date-parts"]?.[0]
    ?? value?.["date-parts"]?.[0]
    ?? value?.["start-date"]?.["date-parts"]?.[0];
  if (!Array.isArray(dateParts) || !dateParts.length) return null;
  const year = String(dateParts[0]).padStart(4, "0");
  const month = String(dateParts[1] ?? 1).padStart(2, "0");
  const day = String(dateParts[2] ?? 1).padStart(2, "0");
  const parsed = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
  return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString();
}

function buildUrl(base, params) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

async function requestJson(url, { method = "GET", body, fetchImpl = nodeHttpsFetch, userAgent = USER_AGENT } = {}) {
  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: {
        Accept: "application/json",
        "User-Agent": userAgent,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const host = new URL(url).hostname;
    const code = error?.cause?.code ?? error?.code;
    throw new ResearchProviderError(
      error instanceof Error && error.name === "TimeoutError"
        ? `Research API request to ${host} timed out.`
        : `Unable to connect to ${host}${typeof code === "string" ? ` (${code})` : ""}.`,
    );
  }

  if (!response.ok) {
    const retryAfter = response.headers.get("retry-after");
    const message = response.status === 429
      ? "Research API rate limit reached; retry after the provider's cooldown."
      : `Research API returned HTTP ${response.status}.`;
    throw new ResearchProviderError(message, { status: response.status, retryAfter });
  }

  try {
    return await response.json();
  } catch {
    throw new ResearchProviderError("Research API returned invalid JSON.");
  }
}

function providerArgs(args) {
  const query = boundedText(args?.query);
  if (!query) throw new ResearchProviderError("A research query is required.");
  const limit = Number(args?.limit ?? MAX_RESULTS);
  return {
    query,
    affiliation: boundedText(args?.affiliation),
    fromDate: boundedText(args?.from_date, 10),
    toDate: boundedText(args?.to_date, 10),
    limit: Number.isInteger(limit) ? Math.min(MAX_RESULTS, Math.max(1, limit)) : MAX_RESULTS,
  };
}

function nihRecords(payload) {
  return list(payload?.results).map((item) => {
    const investigators = list(item.principal_investigators ?? item.principalInvestigators)
      .map((person) => first(person.full_name, person.fullName, person.name))
      .filter(Boolean);
    const institution = first(item.org_name, item.orgName, item.organization?.org_name, item.organization?.name);
    const award = item.award_amount ?? item.awardAmount;
    const funding = [
      first(item.agency_ic_admin, item.agencyIcAdmin),
      award !== undefined && award !== null ? `Award amount: ${award}` : "",
      item.fiscal_year ? `Fiscal year: ${item.fiscal_year}` : "",
    ].filter(Boolean);
    const projectNumber = first(item.project_num, item.projectNum, item.project_number);
    const metadata = {
      provider: "NIH RePORTER",
      researchers: investigators,
      institution,
      funding,
      publication: {},
    };
    return {
      id: projectNumber,
      external_id: projectNumber,
      title: first(item.project_title, item.projectTitle),
      description: first(item.abstract_text, item.abstractText, item.phr_text),
      company: institution,
      organization: institution,
      url: first(item.project_detail_url, item.projectDetailUrl)
        || (projectNumber ? `https://reporter.nih.gov/project-details/${encodeURIComponent(projectNumber)}` : ""),
      published_at: item.project_start_date ?? item.projectStartDate ?? null,
      research_metadata: metadata,
      nih_project_num: projectNumber,
      nih_agency: first(item.agency_ic_admin, item.agencyIcAdmin),
      nih_fiscal_year: item.fiscal_year ?? item.fiscalYear ?? null,
      nih_award_amount: award ?? null,
    };
  }).filter((item) => item.title);
}

async function searchNih(args, options) {
  const { query, affiliation, limit } = providerArgs(args);
  const searchText = [query, affiliation].filter(Boolean).join(" ");
  const fiscalYears = Array.isArray(args?.fiscal_years)
    ? args.fiscal_years.filter((year) => Number.isInteger(year) && year >= 1985 && year <= 2200).slice(0, 20)
    : [];
  const criteria = {
    advanced_text_search: {
      search_field: "all",
      search_text: searchText,
    },
    ...(fiscalYears.length ? { fiscal_years: fiscalYears } : {}),
  };
  const payload = await requestJson("https://api.reporter.nih.gov/v2/projects/search", {
    ...options,
    method: "POST",
    body: {
      criteria,
      include_fields: [
        "ProjectNum", "ProjectTitle", "AbstractText", "PhrText", "OrgName",
        "FiscalYear", "AwardAmount", "ProjectStartDate", "ProjectDetailUrl",
        "AgencyIcAdmin", "PrincipalInvestigators",
      ],
      offset: 0,
      limit,
      sort_field: "project_start_date",
      sort_order: "desc",
    },
  });
  return nihRecords(payload);
}

function europePmcRecords(payload) {
  return list(payload?.resultList?.result).map((item) => {
    const authors = list(item.authorList?.author)
      .map((author) => first(author.fullName, [author.firstName, author.lastName].filter(Boolean).join(" ")))
      .filter(Boolean);
    const affiliations = list(item.authorList?.author).flatMap((author) =>
      list(author.authorAffiliationDetailsList?.authorAffiliation ?? author.affiliation)
        .map((affiliation) => typeof affiliation === "string" ? affiliation : first(affiliation.affiliation))
        .filter(Boolean),
    );
    const grants = list(item.grantList?.grant).map((grant) =>
      [first(grant.grantAgency), first(grant.grantId)].filter(Boolean).join(" "),
    ).filter(Boolean);
    const doi = first(item.doi);
    const pmid = first(item.pmid);
    return {
      id: doi || pmid || first(item.id),
      external_id: doi || pmid || first(item.id),
      doi,
      pmid,
      title: first(item.title),
      description: first(item.abstractText),
      company: affiliations[0] ?? null,
      organization: affiliations[0] ?? null,
      url: doi ? `https://doi.org/${encodeURIComponent(doi)}` : pmid ? `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/` : "",
      published_at: item.firstPublicationDate ?? (item.pubYear ? `${item.pubYear}-01-01` : null),
      research_metadata: {
        provider: "Europe PMC",
        researchers: authors,
        institution: affiliations[0] ?? "",
        funding: grants,
        publication: {
          doi,
          pmid,
          journal: first(item.journalTitle),
          year: first(item.pubYear),
          type: first(item.pubType),
        },
      },
    };
  }).filter((item) => item.title);
}

async function searchEuropePmc(args, options) {
  const { query, affiliation, fromDate, toDate, limit } = providerArgs(args);
  const parts = [query, "sort_date:y"];
  if (affiliation) parts.push(`AFFILIATION:"${affiliation.replaceAll('"', '\\"')}"`);
  if (fromDate) parts.push(`FIRST_PDATE:[${fromDate} TO ${toDate || "3000-12-31"}]`);
  else if (toDate) parts.push(`FIRST_PDATE:[1900-01-01 TO ${toDate}]`);
  const url = buildUrl("https://www.ebi.ac.uk/europepmc/webservices/rest/search", {
    query: parts.join(" AND "),
    format: "json",
    resultType: "core",
    pageSize: limit,
  });
  return europePmcRecords(await requestJson(url, options));
}

function clinicalTrialsRecords(payload) {
  return list(payload?.studies).map((study) => {
    const protocol = study.protocolSection ?? {};
    const identification = protocol.identificationModule ?? {};
    const sponsor = protocol.sponsorCollaboratorsModule?.leadSponsor ?? {};
    const status = protocol.statusModule ?? {};
    const design = protocol.designModule ?? {};
    const contacts = list(protocol.contactsLocationsModule?.centralContacts)
      .map((person) => first(person.name, person.role))
      .filter(Boolean);
    const nctId = first(identification.nctId);
    const organization = first(sponsor.name);
    const updated = status.studyFirstSubmitDate ?? status.studyFirstPostDateStruct?.date;
    return {
      id: nctId,
      external_id: nctId,
      title: first(identification.briefTitle, identification.officialTitle),
      description: first(protocol.descriptionModule?.briefSummary, protocol.descriptionModule?.detailedDescription),
      company: organization,
      organization,
      url: nctId ? `https://clinicaltrials.gov/study/${encodeURIComponent(nctId)}` : "",
      published_at: updated ?? null,
      research_metadata: {
        provider: "ClinicalTrials.gov",
        researchers: contacts,
        institution: organization,
        funding: [organization, first(design.studyType)].filter(Boolean),
        publication: {
          nct_id: nctId,
          status: first(status.overallStatus),
          phase: list(design.phases).join(", "),
        },
      },
    };
  }).filter((item) => item.title);
}

async function searchClinicalTrials(args, options) {
  const { query, affiliation, fromDate, toDate, limit } = providerArgs(args);
  const url = buildUrl("https://clinicaltrials.gov/api/v2/studies", {
    "query.term": query,
    "query.locn": affiliation,
    "filter.advanced": [
      fromDate ? `AREA[StudyFirstPostDate]RANGE[${fromDate},${toDate || "MAX"}]` : "",
      !fromDate && toDate ? `AREA[StudyFirstPostDate]RANGE[MIN,${toDate}]` : "",
    ].filter(Boolean).join(" AND "),
    format: "json",
    pageSize: limit,
    countTotal: false,
  });
  const payload = await requestJson(url, options);
  return clinicalTrialsRecords(payload);
}

function crossrefRecords(payload) {
  return list(payload?.message?.items).map((item) => {
    const authors = list(item.author).map((author) =>
      [first(author.given), first(author.family)].filter(Boolean).join(" "),
    ).filter(Boolean);
    const affiliations = list(item.author).flatMap((author) =>
      list(author.affiliation).map((affiliation) => first(affiliation.name)).filter(Boolean),
    );
    const funders = list(item.funder).map((funder) =>
      [first(funder.name), ...list(funder.award).map((award) => first(award))].filter(Boolean).join(" — "),
    ).filter(Boolean);
    const doi = first(item.DOI);
    const publishedAt = responseDateParts(item.published ?? item["published-print"] ?? item.created);
    const title = first(...list(item.title));
    return {
      id: doi,
      external_id: doi || first(item.URL),
      doi,
      title,
      description: first(item.abstract),
      company: affiliations[0] ?? (first(...list(item.publisher)) || null),
      organization: affiliations[0] ?? "",
      url: first(item.URL) || (doi ? `https://doi.org/${encodeURIComponent(doi)}` : ""),
      published_at: publishedAt,
      research_metadata: {
        provider: "Crossref",
        researchers: authors,
        institution: affiliations[0] ?? "",
        funding: funders,
        publication: {
          doi,
          journal: first(...list(item["container-title"])),
          type: first(item.type),
          publisher: first(...list(item.publisher)),
          issued: publishedAt,
        },
      },
    };
  }).filter((item) => item.title);
}

async function searchCrossref(args, options) {
  const { query, affiliation, fromDate, toDate, limit } = providerArgs(args);
  const url = buildUrl("https://api.crossref.org/works", {
    "query.bibliographic": query,
    "query.affiliation": affiliation,
    filter: [
      fromDate ? `from-pub-date:${fromDate}` : "",
      toDate ? `until-pub-date:${toDate}` : "",
    ].filter(Boolean).join(","),
    select: "DOI,title,author,container-title,published,published-print,published-online,created,URL,abstract,funder,publisher,type",
    rows: limit,
    mailto: process.env.CROSSREF_MAILTO,
  });
  return crossrefRecords(await requestJson(url, {
    ...options,
    userAgent: process.env.CROSSREF_MAILTO
      ? `SignalDesk/1.1 (mailto:${process.env.CROSSREF_MAILTO})`
      : USER_AGENT,
  }));
}

function grantsGovRecords(payload) {
  const hits = list(payload?.data?.oppHits ?? payload?.oppHits);
  return hits.map((item) => {
    const id = first(item.id, item.opportunityId, item.number);
    const number = first(item.number, item.opportunityNumber);
    const agency = first(item.agency, item.agencyName, item.agencyCode);
    const title = first(item.title, item.opportunityTitle);
    return {
      id,
      external_id: id || number,
      title,
      description: first(item.synopsis, item.description, item.summary),
      company: agency,
      organization: agency,
      url: first(item.url, item.opportunityUrl) || (id ? `https://www.grants.gov/search-results-detail/${encodeURIComponent(id)}` : ""),
      published_at: first(item.openDate, item.postDate, item.closeDate) || null,
      research_metadata: {
        provider: "Grants.gov",
        researchers: [],
        institution: agency,
        funding: [number, item.closeDate ? `Close date: ${item.closeDate}` : ""].filter(Boolean),
        publication: {
          opportunity_number: number,
          status: first(item.oppStatus, item.status),
          agency_code: first(item.agencyCode),
        },
      },
    };
  }).filter((item) => item.title);
}

async function searchGrantsGov(args, options) {
  const { query, limit } = providerArgs(args);
  const status = ["posted", "forecasted", "closed", "archived"].includes(args?.status)
    ? args.status
    : "posted";
  const payload = await requestJson("https://api.grants.gov/v1/api/search2", {
    ...options,
    method: "POST",
    body: {
      keyword: query,
      rows: limit,
      startRecordNum: 0,
      oppStatuses: status,
    },
  });
  return grantsGovRecords(payload);
}

const providerSearch = {
  nih_reporter: searchNih,
  europe_pmc: searchEuropePmc,
  clinical_trials: searchClinicalTrials,
  crossref: searchCrossref,
  grants_gov: searchGrantsGov,
};

export async function searchResearchProvider(provider, args, options = {}) {
  const search = providerSearch[provider];
  if (!search) throw new ResearchProviderError("Unsupported research provider.");
  return search(args, options);
}
