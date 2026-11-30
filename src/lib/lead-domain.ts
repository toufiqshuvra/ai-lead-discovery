export const LEAD_STATUSES = ["new", "qualified", "contacted", "in_progress", "won", "lost", "archived"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export type LeadRecord = {
  id: string;
  workspace_id: string;
  source_id: string | null;
  external_id: string;
  title: string;
  company: string | null;
  description: string;
  url: string | null;
  status: LeadStatus;
  category_id: string | null;
  ai_relevance_score: number | null;
  ai_classification: string | null;
  ai_explanation: string | null;
  ai_summary: string;
  record_type: "lead" | "article";
  outreach_draft: string | null;
  research_metadata: {
    provider?: string;
    researchers?: string[];
    institution?: string;
    funding?: string[];
    publication?: Record<string, string | number | boolean>;
  } | null;
  discovered_at: string;
};

export function isLeadStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && LEAD_STATUSES.includes(value as LeadStatus);
}

export function dedupeLeads<T extends Pick<LeadRecord, "id" | "source_id" | "external_id" | "url">>(leads: T[]): T[] {
  const seen = new Set<string>();
  return leads.filter((lead) => {
    const key = lead.source_id
      ? `${lead.source_id}:${lead.external_id.trim().toLowerCase()}`
      : lead.url?.trim().toLowerCase() || lead.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  // Spreadsheet applications may interpret a leading formula marker as executable content.
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""').replace(/\r?\n/g, " ")}"`;
}

const CSV_COLUMNS: (keyof LeadRecord)[] = [
  "title", "company", "description", "url", "status", "ai_relevance_score",
  "ai_classification", "ai_explanation", "outreach_draft", "discovered_at",
];

export function leadsToCsv(leads: LeadRecord[]): string {
  const unique = dedupeLeads(leads);
  return [
    CSV_COLUMNS.map(csvCell).join(","),
    ...unique.map((lead) => CSV_COLUMNS.map((column) => csvCell(lead[column])).join(",")),
  ].join("\r\n");
}
