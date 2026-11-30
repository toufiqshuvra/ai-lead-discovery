import { z } from "zod";

const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const prohibitedArgumentName = /^(authorization|cookie|cookies|password|passwd|secret|token|api[_-]?key|headers?)$/i;
export const SOURCE_PROVIDERS = ["api_anything", "nih_reporter", "europe_pmc", "clinical_trials", "crossref", "grants_gov"] as const;

function isSafeArgumentTree(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (Array.isArray(value)) return value.length <= 100 && value.every((item) => isSafeArgumentTree(item, depth + 1));
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    return entries.length <= 100 && entries.every(([key, item]) => !prohibitedArgumentName.test(key) && isSafeArgumentTree(item, depth + 1));
  }
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

export const sourceInputSchema = z.object({
  workspace_id: z.string().uuid(),
  name: z.string().trim().min(2).max(100),
  provider: z.enum(SOURCE_PROVIDERS).default("api_anything"),
  site: z.string().trim().regex(identifier, "Use a configured API Anything site identifier."),
  operation: z.string().trim().regex(identifier, "Use a documented operation identifier."),
  arguments: z.record(z.string(), z.unknown()).default({}),
  category_id: z.string().uuid().nullable().optional(),
  terms_url: z.string().url().refine((value) => value.startsWith("https://"), "Source terms must use HTTPS.").max(2048).nullable().optional(),
}).superRefine((value, context) => {
  if (JSON.stringify(value.arguments).length > 16000) {
    context.addIssue({ code: "custom", path: ["arguments"], message: "Arguments must be 16 KB or less." });
  }
  if (!isSafeArgumentTree(value.arguments)) {
    context.addIssue({ code: "custom", path: ["arguments"], message: "Arguments cannot contain credentials, headers, or unsupported values." });
  }
  if (value.provider !== "api_anything") {
    const allowedKeys = new Set(["query", "affiliation", "from_date", "to_date", "limit", "status", "fiscal_years"]);
    if (Object.keys(value.arguments).some((key) => !allowedKeys.has(key))) {
      context.addIssue({ code: "custom", path: ["arguments"], message: "Official provider sources only accept documented query, filter, and limit options." });
    }
    if (typeof value.arguments.query !== "string" || !value.arguments.query.trim() || value.arguments.query.length > 300) {
      context.addIssue({ code: "custom", path: ["arguments", "query"], message: "A research query of 1–300 characters is required." });
    }
    if (value.arguments.affiliation !== undefined &&
        (typeof value.arguments.affiliation !== "string" || value.arguments.affiliation.length > 200)) {
      context.addIssue({ code: "custom", path: ["arguments", "affiliation"], message: "Affiliation must be 200 characters or fewer." });
    }
    for (const key of ["from_date", "to_date"] as const) {
      const date = value.arguments[key];
      if (date !== undefined && (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) {
        context.addIssue({ code: "custom", path: ["arguments", key], message: "Dates must use YYYY-MM-DD format." });
      }
    }
    if (value.arguments.limit !== undefined &&
        (!Number.isInteger(value.arguments.limit) || Number(value.arguments.limit) < 1 || Number(value.arguments.limit) > 25)) {
      context.addIssue({ code: "custom", path: ["arguments", "limit"], message: "Result limit must be an integer from 1 to 25." });
    }
    if (value.arguments.status !== undefined &&
        (value.provider !== "grants_gov" || !["posted", "forecasted", "closed", "archived"].includes(String(value.arguments.status)))) {
      context.addIssue({ code: "custom", path: ["arguments", "status"], message: "Grants.gov status must be posted, forecasted, closed, or archived." });
    }
    if (value.arguments.fiscal_years !== undefined &&
        (value.provider !== "nih_reporter" ||
          !Array.isArray(value.arguments.fiscal_years) ||
          value.arguments.fiscal_years.length > 20 ||
          value.arguments.fiscal_years.some((year) => !Number.isInteger(year) || Number(year) < 1985 || Number(year) > 2200))) {
      context.addIssue({ code: "custom", path: ["arguments", "fiscal_years"], message: "NIH fiscal years must be a list of years from 1985 to 2200." });
    }
  }
});

export const scheduleInputSchema = z.object({
  workspace_id: z.string().uuid(),
  source_id: z.string().uuid(),
  name: z.string().trim().min(2).max(100),
  interval_minutes: z.number().int().min(15).max(525600),
});
