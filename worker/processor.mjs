
import { createHash } from "node:crypto";
import {
  createApiCatalog,
  researchCandidates,
  validatePlannedOperation,
  validateOperationArguments,
} from "./catalog.mjs";
import { searchResearchProvider } from "./research-providers.mjs";

const MAX_RECORDS = 100;
const MAX_TEXT = 10000;

const CREDENTIAL_KEY =
  /^(authorization|cookie|cookies|password|passwd|secret|token|api[_-]?key|headers?)$/i;

function safeArguments(value, depth = 0) {
  if (depth > 8) return false;

  if (Array.isArray(value)) {
    return (
      value.length <= 100 &&
      value.every((item) => safeArguments(item, depth + 1))
    );
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value);

    return (
      entries.length <= 100 &&
      entries.every(
        ([key, item]) =>
          !CREDENTIAL_KEY.test(key) &&
          safeArguments(item, depth + 1)
      )
    );
  }

  return (
    value === null ||
    ["string", "number", "boolean"].includes(typeof value)
  );
}

export function sanitizeText(value, maxLength = MAX_TEXT) {
  if (value === null || value === undefined) return "";

  const text = typeof value === "string" ? value : String(value);

  return text
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function firstValue(record, keys) {
  for (const key of keys) {
    const value = record?.[key];

    if (typeof value === "string" && value.trim()) {
      return value;
    }

    if (typeof value === "number") {
      return String(value);
    }
  }

  return "";
}

function safeUrl(value) {
  const candidate = sanitizeText(value, 2048);

  try {
    const url = new URL(candidate);

    return url.protocol === "https:" ||
      url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function publicRecordProjection(record) {
  if (
    !record ||
    typeof record !== "object" ||
    Array.isArray(record)
  ) {
    return {};
  }

  const allowed = {};

  for (const [key, value] of Object.entries(record)) {
    if (CREDENTIAL_KEY.test(key)) continue;

    if (
      ["string", "number", "boolean"].includes(typeof value) ||
      value === null
    ) {
      allowed[key.slice(0, 80)] =
        typeof value === "string"
          ? sanitizeText(value, 2000)
          : value;
    }
  }

  return allowed;
}

export function normalizePublicRecord(record, sourceId) {
  const safe = publicRecordProjection(record);

  const metadata =
    record?.research_metadata &&
    typeof record.research_metadata === "object"
      ? record.research_metadata
      : {};

  const publication =
    metadata.publication &&
    typeof metadata.publication === "object"
      ? metadata.publication
      : {};

  const title = sanitizeText(
    firstValue(safe, ["title", "name", "subject", "headline"]),
    500
  );

  if (!title) return null;

  const url = safeUrl(
    firstValue(safe, [
      "url",
      "link",
      "permalink",
      "html_url",
      "web_url",
    ])
  );

  const doi = sanitizeText(
    firstValue(safe, ["doi", "DOI"]) ||
      firstValue(publication, ["doi"]),
    500
  )
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .toLowerCase();

  const externalId =
    sanitizeText(
      doi ||
        firstValue(safe, [
          "external_id",
          "id",
          "objectID",
          "pmid",
          "nctId",
          "guid",
        ]),
      500
    ) ||
    url ||
    createHash("sha256")
      .update(JSON.stringify(safe))
      .digest("hex");

  const dateText = firstValue(safe, [
    "published_at",
    "created_at",
    "createdAt",
    "posted",
    "date",
    "updatedAt",
  ]);

  const publishedAt =
    dateText && Number.isFinite(Date.parse(dateText))
      ? new Date(dateText).toISOString()
      : null;

  const researchers = Array.isArray(metadata.researchers)
    ? metadata.researchers
        .filter((name) => typeof name === "string")
        .map((name) => sanitizeText(name, 240))
        .slice(0, 100)
    : [];

  const funding = Array.isArray(metadata.funding)
    ? metadata.funding
        .filter((item) => typeof item === "string")
        .map((item) => sanitizeText(item, 500))
        .slice(0, 50)
    : [];

  const institution = sanitizeText(metadata.institution, 500);

  const researchMetadata = {
    provider: sanitizeText(metadata.provider, 100),
    researchers,
    institution,
    funding,

    publication: Object.fromEntries(
      Object.entries(publication)
        .filter(([, value]) =>
          ["string", "number", "boolean"].includes(typeof value)
        )
        .slice(0, 30)
        .map(([key, value]) => [
          sanitizeText(key, 80),
          typeof value === "string"
            ? sanitizeText(value, 500)
            : value,
        ])
    ),
  };

  return {
    source_id: sourceId,
    external_id: externalId,
    title,

    company:
      sanitizeText(
        firstValue(safe, [
          "company",
          "organization",
          "org",
          "owner",
          "publisher",
        ]) || institution,
        500
      ) || null,

    description: sanitizeText(
      firstValue(safe, [
        "description",
        "summary",
        "content",
        "snippet",
        "text",
        "body",
      ]),
      5000
    ),

    url,
    published_at: publishedAt,
    raw_record: safe,
    research_metadata: researchMetadata,
  };
}

export function getDeduplicationKey(record, sourceId) {
  const doi = sanitizeText(
    record.research_metadata?.publication?.doi ??
      record.raw_record?.doi ??
      record.raw_record?.DOI,
    500
  )
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .toLowerCase();

  if (/^10\.\d{4,9}\//.test(doi)) {
    return `doi:${doi}`;
  }

  if (record.url) {
    const url = new URL(record.url);

    url.search = "";
    url.hash = "";

    url.pathname = url.pathname
      .replace(/\/+$/, "")
      .toLowerCase();

    return `url:${url.hostname.toLowerCase()}${url.pathname}`;
  }

  return `source:${sourceId ?? ""}:${record.external_id}`;
}

export function mapApiOutcome(result) {
  const resultClass =
    typeof result?.class === "string"
      ? result.class
      : "unknown";

  if (result?.ok === true) {
    return {
      status: "completed",
      resultClass,
      reason: null,
    };
  }

  if (resultClass === "blocked") {
    return {
      status: "blocked",
      resultClass,
      reason:
        sanitizeText(result?.reason, 2000) ||
        "API Anything blocked this read.",
    };
  }

  if (resultClass === "rate") {
    return {
      status: "rate_limited",
      resultClass,
      reason:
        sanitizeText(result?.reason, 2000) ||
        "API Anything reported a rate limit.",
    };
  }

  if (resultClass === "pending") {
    return {
      status: "pending",
      resultClass,
      reason:
        sanitizeText(result?.reason ?? result?.job, 2000) ||
        "API Anything returned a pending result; the call was not repeated.",
    };
  }

  return {
    status: "failed",
    resultClass,
    reason:
      sanitizeText(result?.reason, 2000) ||
      "API Anything returned an unsuccessful result.",
  };
}

function unwrapRecords(value, depth = 0) {
  if (
    depth > 4 ||
    value === null ||
    typeof value !== "object"
  ) {
    return [];
  }

  if (Array.isArray(value)) {
    return value
      .flatMap((item) => unwrapRecords(item, depth + 1))
      .slice(0, MAX_RECORDS);
  }

  const recordKeys = [
    "results",
    "items",
    "studies",
    "articles",
    "records",
    "data",
    "works",
    "papers",
    "opportunities",
    "hits",
    "projects",
  ];

  for (const key of recordKeys) {
    if (value[key] !== undefined) {
      const records = unwrapRecords(value[key], depth + 1);

      if (records.length) {
        return records;
      }
    }
  }

  if (
    firstValue(value, [
      "title",
      "name",
      "subject",
      "headline",
    ])
  ) {
    return [value];
  }

  return [];
}

function providerRecord(record, providerName) {
  if (
    !record ||
    typeof record !== "object" ||
    Array.isArray(record)
  ) {
    return record;
  }

  const metadata =
    record.research_metadata &&
    typeof record.research_metadata === "object"
      ? record.research_metadata
      : {};

  return {
    ...record,

    research_metadata: {
      ...metadata,
      provider: metadata.provider || providerName,
    },
  };
}

function plannedSourceSummary(
  source,
  candidate,
  status,
  recordsFound = 0,
  reason = ""
) {
  return {
    id: source.id,
    kind: candidate.kind,
    label: candidate.label,
    reason: sanitizeText(source.reason, 500),
    status,
    records_found: recordsFound,

    ...(reason
      ? { error: sanitizeText(reason, 500) }
      : {}),
  };
}

async function processSearchJob({
  job,
  repository,
  apiCall,
  classify,
  classifyRecords,
  planResearch,
  catalog,
  researchProvider,
  workspaceSettings,
  recordsFound,
  recordsAdded,
}) {
  if (typeof planResearch !== "function") {
    throw new Error(
      "OpenAI research planning is not configured."
    );
  }

  const taxonomy = await repository.getCategories(
    job.workspace_id
  );

  const candidates = researchCandidates(
    job.search_query,
    taxonomy,
    catalog
  );

  const plan = await planResearch(
    job.search_query,
    taxonomy,
    candidates
  );

  const candidatesById = new Map(
    candidates.map((candidate) => [
      candidate.id,
      candidate,
    ])
  );

  const collected = [];
  const sourceResults = [];
  const failures = [];

  for (const source of plan.sources) {
    const candidate = candidatesById.get(source.id);

    if (!candidate) {
      failures.push(
        `The research plan selected an unavailable source (${sanitizeText(
          source.id,
          120
        )}).`
      );

      continue;
    }

    const validationError = validatePlannedOperation(
      candidate,
      source.arguments,
      catalog
    );

    if (validationError) {
      failures.push(
        `${candidate.label}: ${validationError}.`
      );

      sourceResults.push(
        plannedSourceSummary(
          source,
          candidate,
          "invalid",
          0,
          validationError
        )
      );

      continue;
    }

    try {
      if (
        repository.isWorkspaceActive &&
        !(await repository.isWorkspaceActive(
          job.workspace_id
        ))
      ) {
        await repository.finishJob(job.id, {
          status: "blocked",
          result_class: "workspace_archived",
          result_reason: "Workspace is archived.",
          records_found: recordsFound,
          records_added: recordsAdded,
        });

        return {
          status: "blocked",
          recordsFound,
          recordsAdded,
        };
      }

      let rawRecords;

      if (candidate.kind === "provider") {
        const provider = candidate.id.slice(
          "provider:".length
        );

        rawRecords = await researchProvider(
          provider,
          source.arguments
        );
      } else {
        const result = await apiCall(
          candidate.site,
          candidate.operation,
          source.arguments,
          {
            maxTier: 1,
            callOnly: true,
          }
        );

        const outcome = mapApiOutcome(result);

        if (!result?.ok) {
          throw new Error(outcome.reason);
        }

        rawRecords = unwrapRecords(result.data);
      }

      const records = (
        Array.isArray(rawRecords)
          ? rawRecords
          : unwrapRecords(rawRecords)
      )
        .slice(0, MAX_RECORDS)
        .map((record) =>
          providerRecord(record, candidate.label)
        );

      collected.push(...records);

      sourceResults.push(
        plannedSourceSummary(
          source,
          candidate,
          "completed",
          records.length
        )
      );
    } catch (error) {
      const reason = sanitizeText(
        error instanceof Error
          ? error.message
          : "Source request failed.",
        500
      );

      failures.push(`${candidate.label}: ${reason}`);

      sourceResults.push(
        plannedSourceSummary(
          source,
          candidate,
          "failed",
          0,
          reason
        )
      );
    }
  }

  if (
    !sourceResults.some(
      (result) => result.status === "completed"
    )
  ) {
    const message =
      failures.join(" ").slice(0, 2000) ||
      "The research plan did not include a usable public source.";

    await repository.finishJob(job.id, {
      status: "failed",
      result_class: "research_sources_failed",
      result_reason: message,
      error_message: message,
      search_keywords: plan.keywords,
      search_plan: sourceResults,
      records_found: 0,
      records_added: 0,
    });

    return {
      status: "failed",
      recordsFound: 0,
      recordsAdded: 0,
      reason: message,
    };
  }

  const uniqueRecords = new Map();

  for (const record of collected) {
    const normalized = normalizePublicRecord(
      record,
      null
    );

    if (!normalized) continue;

    const key = getDeduplicationKey(
      normalized,
      null
    );

    if (!uniqueRecords.has(key)) {
      uniqueRecords.set(key, normalized);
    }
  }

  recordsFound = uniqueRecords.size;

  const records = [...uniqueRecords.entries()];

  const criteria =
    workspaceSettings?.ai_classification_criteria ?? "";

  const batchSize = 3;

  for (
    let offset = 0;
    offset < records.length;
    offset += batchSize
  ) {
    if (
      repository.isWorkspaceActive &&
      !(await repository.isWorkspaceActive(
        job.workspace_id
      ))
    ) {
      await repository.finishJob(job.id, {
        status: "blocked",
        result_class: "workspace_archived",
        result_reason: "Workspace is archived.",
        search_keywords: plan.keywords,
        search_plan: sourceResults,
        records_found: recordsFound,
        records_added: recordsAdded,
      });

      return {
        status: "blocked",
        recordsFound,
        recordsAdded,
      };
    }

    const batch = records.slice(
      offset,
      offset + batchSize
    );

    const suggestions =
      typeof classifyRecords === "function"
        ? await classifyRecords(
            batch.map(([, record]) => record),
            taxonomy,
            criteria
          )
        : await Promise.all(
            batch.map(([, record]) =>
              classify(record, taxonomy, criteria)
            )
          );

    for (
      let index = 0;
      index < batch.length;
      index += 1
    ) {
      if (
        repository.isWorkspaceActive &&
        !(await repository.isWorkspaceActive(
          job.workspace_id
        ))
      ) {
        await repository.finishJob(job.id, {
          status: "blocked",
          result_class: "workspace_archived",
          result_reason: "Workspace is archived.",
          search_keywords: plan.keywords,
          search_plan: sourceResults,
          records_found: recordsFound,
          records_added: recordsAdded,
        });

        return {
          status: "blocked",
          recordsFound,
          recordsAdded,
        };
      }

      const [dedupeKey, normalized] = batch[index];
      const suggestion = suggestions[index];

      if (
        !suggestion ||
        suggestion.record_type === "irrelevant" ||
        suggestion.score < 20
      ) {
        continue;
      }

      const validCategory = taxonomy.some(
        (category) =>
          category.id === suggestion.category_id
      );

      const row = {
        ...normalized,

        workspace_id: job.workspace_id,

        category_id: validCategory
          ? suggestion.category_id
          : null,

        ai_relevance_score: suggestion.score,

        ai_classification:
          sanitizeText(
            suggestion.classification,
            120
          ) || null,

        ai_explanation: sanitizeText(
          suggestion.explanation,
          2000
        ),

        ai_summary: sanitizeText(
          suggestion.summary,
          1000
        ),

        record_type:
          suggestion.record_type === "article"
            ? "article"
            : "lead",

        outreach_draft:
          suggestion.record_type === "lead"
            ? sanitizeText(
                suggestion.outreach_draft,
                5000
              ) || null
            : null,

        status: "new",
      };

      if (
        await repository.saveResearchOpportunity(
          row,
          dedupeKey
        )
      ) {
        recordsAdded += 1;
      }
    }
  }

  const warning = failures.length
    ? failures.join(" ").slice(0, 2000)
    : null;

  const status = warning
    ? "failed"
    : "completed";

  await repository.finishJob(job.id, {
    status,

    result_class: warning
      ? "partial_research_failure"
      : "completed",

    result_reason: warning,
    error_message: warning,
    search_keywords: plan.keywords,
    search_plan: sourceResults,
    records_found: recordsFound,
    records_added: recordsAdded,
  });

  return {
    status,
    recordsFound,
    recordsAdded,
    ...(warning ? { reason: warning } : {}),
  };
}

export async function processResearchJob({
  job,
  repository,
  apiCall,
  classify,
  classifyRecords,
  planResearch,
  catalog = createApiCatalog(),
  researchProvider = searchResearchProvider,
}) {
  let recordsFound = 0;
  let recordsAdded = 0;

  try {
    const workspaceSettings =
      repository.getWorkspaceSettings
        ? await repository.getWorkspaceSettings(
            job.workspace_id
          )
        : null;

    if (workspaceSettings?.archived_at) {
      await repository.finishJob(job.id, {
        status: "blocked",
        result_class: "workspace_archived",
        result_reason: "Workspace is archived.",
      });

      return {
        status: "blocked",
        recordsFound: 0,
        recordsAdded: 0,
      };
    }

    // Natural-language research job.
    if (
      typeof job.search_query === "string" &&
      job.search_query.trim()
    ) {
      return await processSearchJob({
        job,
        repository,
        apiCall,
        classify,
        classifyRecords,
        planResearch,
        catalog,
        researchProvider,
        workspaceSettings,
        recordsFound,
        recordsAdded,
      });
    }

    // Configured source research job.
    const source = await repository.getSource(
      job.source_id
    );

    if (
      !source ||
      !source.enabled ||
      source.archived_at
    ) {
      await repository.finishJob(job.id, {
        status: "blocked",
        result_class: "source_disabled",
        result_reason:
          "Source is missing or disabled.",
      });

      return {
        status: "blocked",
        recordsFound: 0,
        recordsAdded: 0,
      };
    }

    // Preserve source and argument security validation.
    if (
      !source.site ||
      !source.operation ||
      !source.arguments ||
      typeof source.arguments !== "object" ||
      Array.isArray(source.arguments) ||
      !safeArguments(source.arguments) ||
      JSON.stringify(source.arguments).length > 16000
    ) {
      throw new Error(
        "Source site, operation, and JSON arguments are invalid."
      );
    }

    // Normalize API Anything operation identifiers.
    let apiSite = source.site;
    let apiOperation = source.operation;

    if (source.provider === "api_anything") {
      if (
        typeof apiSite !== "string" ||
        typeof apiOperation !== "string"
      ) {
        throw new Error(
          "API Anything site and operation must be strings."
        );
      }

      apiSite = apiSite.trim();
      apiOperation = apiOperation.trim();

      const lookupId =
        `api:${apiSite}.${apiOperation}`;

      const catalogOperation =
        catalog.get(lookupId);

      const safeId =
        /^[a-zA-Z0-9_.:-]{1,200}$/.test(lookupId)
          ? lookupId
          : "[invalid operation identifier]";

      // Diagnostic logging without source arguments
      // or API credentials.
      console.info("[Source Debug]", {
        sourceId: source.id,
        provider: source.provider,
        lookupId: safeId,
        catalogSize: catalog.size,
        supported: Boolean(catalogOperation),
      });

      // Never bypass the approved operation catalog.
      if (!catalogOperation) {
        throw new Error(
          `The configured API Anything read operation is not installed or supported: ${safeId}. Select an approved operation in the source settings.`
        );
      }

      const validationError =
        validateOperationArguments(
          catalogOperation.params,
          source.arguments
        );

      if (validationError) {
        throw new Error(
          `The configured API Anything arguments are invalid: ${validationError}.`
        );
      }
    }

    const startedAt = Date.now();

    // Execute the validated source.
    const result =
      source.provider === "api_anything"
        ? await apiCall(
            apiSite,
            apiOperation,
            source.arguments,
            {
              maxTier: 1,
              callOnly: true,
            }
          )
        : {
            ok: true,
            class: "ok",
            tier: 1,
            ms: 0,

            data: await researchProvider(
              source.provider,
              source.arguments
            ),
          };

    if (source.provider !== "api_anything") {
      result.ms = Date.now() - startedAt;
    }

    const outcome = mapApiOutcome(result);

    if (!result?.ok) {
      await repository.finishJob(job.id, {
        status: outcome.status,
        result_class: outcome.resultClass,

        result_tier: Number.isInteger(result?.tier)
          ? result.tier
          : null,

        result_ms: Number.isInteger(result?.ms)
          ? result.ms
          : null,

        result_reason: outcome.reason,
      });

      return {
        status: outcome.status,
        recordsFound: 0,
        recordsAdded: 0,
      };
    }

    // Support flat arrays and nested API responses.
    const records = (
      Array.isArray(result.data)
        ? result.data
        : unwrapRecords(result.data)
    ).slice(0, MAX_RECORDS);

    const taxonomy =
      await repository.getCategories(
        job.workspace_id
      );

    const classificationCriteria =
      workspaceSettings?.ai_classification_criteria ??
      "";

    const uniqueRecords = new Map();

    for (const record of records) {
      const normalized = normalizePublicRecord(
        record,
        source.id
      );

      if (
        normalized &&
        !uniqueRecords.has(normalized.external_id)
      ) {
        uniqueRecords.set(
          normalized.external_id,
          normalized
        );
      }
    }

    recordsFound = uniqueRecords.size;

    for (const normalized of uniqueRecords.values()) {
      if (
        repository.isWorkspaceActive &&
        !(await repository.isWorkspaceActive(
          job.workspace_id
        ))
      ) {
        return {
          status: "blocked",
          recordsFound,
          recordsAdded,
        };
      }

      const suggestion = await classify(
        normalized,
        taxonomy,
        classificationCriteria
      );

      if (
        repository.isWorkspaceActive &&
        !(await repository.isWorkspaceActive(
          job.workspace_id
        ))
      ) {
        return {
          status: "blocked",
          recordsFound,
          recordsAdded,
        };
      }

      const validCategory = taxonomy.some(
        (category) =>
          category.id === suggestion.category_id
      );

      const row = {
        ...normalized,

        workspace_id: job.workspace_id,

        category_id: validCategory
          ? suggestion.category_id
          : null,

        ai_relevance_score: suggestion.score,

        ai_classification:
          sanitizeText(
            suggestion.classification,
            120
          ) || null,

        ai_explanation: sanitizeText(
          suggestion.explanation,
          2000
        ),

        ai_summary: sanitizeText(
          suggestion.summary,
          1000
        ),

        record_type:
          suggestion.record_type === "article"
            ? "article"
            : "lead",

        outreach_draft:
          suggestion.record_type === "article"
            ? null
            : sanitizeText(
                suggestion.outreach_draft,
                5000
              ) || null,

        status: "new",
      };

      if (
        await repository.saveResearchOpportunity(
          row,
          getDeduplicationKey(
            normalized,
            source.id
          )
        )
      ) {
        recordsAdded += 1;
      }
    }

    await repository.finishJob(job.id, {
      status: "completed",
      result_class: outcome.resultClass,

      result_tier: Number.isInteger(result?.tier)
        ? result.tier
        : null,

      result_ms: Number.isInteger(result?.ms)
        ? result.ms
        : null,

      result_reason: null,
      records_found: recordsFound,
      records_added: recordsAdded,
    });

    return {
      status: "completed",
      recordsFound,
      recordsAdded,
    };
  } catch (error) {
    const message = sanitizeText(
      error instanceof Error
        ? error.message
        : "Unexpected worker error.",
      2000
    );

    const rateLimited =
      Number(error?.status) === 429;

    const status = rateLimited
      ? "rate_limited"
      : "failed";

    await repository.finishJob(job.id, {
      status,

      result_class: rateLimited
        ? "rate"
        : "worker_error",

      result_reason: message,
      error_message: message,
      records_found: recordsFound,
      records_added: recordsAdded,
    });

    return {
      status,
      recordsFound,
      recordsAdded,
      reason: message,
    };
  }
}
