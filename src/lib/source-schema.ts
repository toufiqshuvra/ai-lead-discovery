import { z } from "zod";

const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const prohibitedArgumentName = /^(authorization|cookie|cookies|password|passwd|secret|token|api[_-]?key|headers?)$/i;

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
});

export const scheduleInputSchema = z.object({
  workspace_id: z.string().uuid(),
  source_id: z.string().uuid(),
  name: z.string().trim().min(2).max(100),
  interval_minutes: z.number().int().min(15).max(525600),
});
