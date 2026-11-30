import { createHash } from "node:crypto";

const MAX_RECORDS = 100;
const MAX_TEXT = 10000;
const CREDENTIAL_KEY = /^(authorization|cookie|cookies|password|passwd|secret|token|api[_-]?key|headers?)$/i;

function safeArguments(value, depth = 0) {
  if (depth > 8) return false;
  if (Array.isArray(value)) return value.length <= 100 && value.every((item) => safeArguments(item, depth + 1));
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    return entries.length <= 100 && entries.every(([key, item]) => !CREDENTIAL_KEY.test(key) && safeArguments(item, depth + 1));
  }
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

export function sanitizeText(value, maxLength = MAX_TEXT) {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : String(value);
  return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function firstValue(record, keys) {
  for (const key of keys) {
    const value = record?.[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number") return String(value);
  }
  return "";
}

function safeUrl(value) {
  const candidate = sanitizeText(value, 2048);
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function publicRecordProjection(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return {};
  const allowed = {};
  for (const [key, value] of Object.entries(record)) {
    if (CREDENTIAL_KEY.test(key)) continue;
    if (["string", "number", "boolean"].includes(typeof value) || value === null) {
      allowed[key.slice(0, 80)] = typeof value === "string" ? sanitizeText(value, 2000) : value;
    }
  }
  return allowed;
}

export function normalizePublicRecord(record, sourceId) {
  const safe = publicRecordProjection(record);
  const title = sanitizeText(firstValue(safe, ["title", "name", "subject", "headline"]), 500);
  if (!title) return null;
  const url = safeUrl(firstValue(safe, ["url", "link", "permalink", "html_url", "web_url"]));
  const externalId = sanitizeText(firstValue(safe, ["id", "objectID", "external_id", "guid"]), 500)
    || url
    || createHash("sha256").update(JSON.stringify(safe)).digest("hex");
  const dateText = firstValue(safe, ["published_at", "created_at", "createdAt", "posted", "date", "updatedAt"]);
  const publishedAt = dateText && Number.isFinite(Date.parse(dateText)) ? new Date(dateText).toISOString() : null;
  return {
    source_id: sourceId,
    external_id: externalId,
    title,
    company: sanitizeText(firstValue(safe, ["company", "organization", "org", "owner", "publisher"]), 500) || null,
    description: sanitizeText(firstValue(safe, ["description", "summary", "content", "snippet", "text", "body"]), 5000),
    url,
    published_at: publishedAt,
    raw_record: safe,
  };
}

export function mapApiOutcome(result) {
  const resultClass = typeof result?.class === "string" ? result.class : "unknown";
  if (result?.ok === true) return { status: "completed", resultClass, reason: null };
  if (resultClass === "blocked") return { status: "blocked", resultClass, reason: sanitizeText(result?.reason, 2000) || "API Anything blocked this read." };
  if (resultClass === "rate") return { status: "rate_limited", resultClass, reason: sanitizeText(result?.reason, 2000) || "API Anything reported a rate limit." };
  if (resultClass === "pending") return { status: "pending", resultClass, reason: sanitizeText(result?.reason ?? result?.job, 2000) || "API Anything returned a pending result; the call was not repeated." };
  return { status: "failed", resultClass, reason: sanitizeText(result?.reason, 2000) || "API Anything returned an unsuccessful result." };
}

export async function processResearchJob({ job, repository, apiCall, classify }) {
  try {
    const source = await repository.getSource(job.source_id);
    if (!source || !source.enabled) {
      await repository.finishJob(job.id, { status: "blocked", result_class: "source_disabled", result_reason: "Source is missing or disabled." });
      return { status: "blocked", recordsFound: 0, recordsAdded: 0 };
    }
    if (!source.site || !source.operation || !source.arguments || typeof source.arguments !== "object" ||
        Array.isArray(source.arguments) || !safeArguments(source.arguments) || JSON.stringify(source.arguments).length > 16000) {
      throw new Error("Source site, operation, and JSON arguments are invalid.");
    }
    const result = await apiCall(source.site, source.operation, source.arguments, { maxTier: 1 });
    const outcome = mapApiOutcome(result);
    if (!result?.ok) {
      await repository.finishJob(job.id, {
        status: outcome.status,
        result_class: outcome.resultClass,
        result_tier: Number.isInteger(result?.tier) ? result.tier : null,
        result_ms: Number.isInteger(result?.ms) ? result.ms : null,
        result_reason: outcome.reason,
      });
      return { status: outcome.status, recordsFound: 0, recordsAdded: 0 };
    }

    const records = Array.isArray(result.data) ? result.data.slice(0, MAX_RECORDS) : [];
    const taxonomy = await repository.getCategories(job.workspace_id);
    const uniqueRecords = new Map();
    for (const record of records) {
      const normalized = normalizePublicRecord(record, source.id);
      if (normalized && !uniqueRecords.has(normalized.external_id)) uniqueRecords.set(normalized.external_id, normalized);
    }

    const rows = [];
    for (const normalized of uniqueRecords.values()) {
      const suggestion = await classify(normalized, taxonomy);
      const validCategory = taxonomy.some((category) => category.id === suggestion.category_id);
      rows.push({
        ...normalized,
        workspace_id: job.workspace_id,
        category_id: validCategory ? suggestion.category_id : null,
        ai_relevance_score: suggestion.score,
        ai_classification: sanitizeText(suggestion.classification, 120) || null,
        ai_explanation: sanitizeText(suggestion.explanation, 2000),
        outreach_draft: sanitizeText(suggestion.outreach_draft, 5000) || null,
        status: "new",
      });
    }
    const recordsAdded = rows.length ? await repository.upsertOpportunities(rows) : 0;
    await repository.finishJob(job.id, {
      status: "completed",
      result_class: outcome.resultClass,
      result_tier: Number.isInteger(result?.tier) ? result.tier : null,
      result_ms: Number.isInteger(result?.ms) ? result.ms : null,
      result_reason: null,
      records_found: uniqueRecords.size,
      records_added: recordsAdded,
    });
    return { status: "completed", recordsFound: uniqueRecords.size, recordsAdded };
  } catch (error) {
    const message = sanitizeText(error instanceof Error ? error.message : "Unexpected worker error.", 2000);
    await repository.finishJob(job.id, { status: "failed", result_class: "worker_error", result_reason: message });
    return { status: "failed", recordsFound: 0, recordsAdded: 0, reason: message };
  }
}
