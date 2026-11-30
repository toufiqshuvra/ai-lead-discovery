import { NextResponse } from "next/server";
import { dedupeLeads, isLeadStatus, leadsToCsv, type LeadRecord } from "@/lib/lead-domain";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const url = new URL(request.url);
  const workspaceId = url.searchParams.get("workspace");
  if (!workspaceId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workspaceId)) {
    return NextResponse.json({ error: "A valid workspace is required" }, { status: 400 });
  }

  const selectFields = "id,workspace_id,source_id,external_id,title,company,description,url,status,category_id,ai_relevance_score,ai_classification,ai_explanation,outreach_draft,discovered_at";
  const base = () => supabase.from("opportunities").select(selectFields)
    .eq("workspace_id", workspaceId).order("discovered_at", { ascending: false }).limit(5000);
  const search = url.searchParams.get("q")?.trim();
  const status = url.searchParams.get("status");
  const category = url.searchParams.get("category");
  let data: LeadRecord[] = [];
  if (search) {
    const results = await Promise.all([
      base().ilike("title", `%${search.slice(0, 120)}%`),
      base().ilike("company", `%${search.slice(0, 120)}%`),
      base().ilike("description", `%${search.slice(0, 120)}%`),
    ]);
    if (results.some((result) => result.error)) return NextResponse.json({ error: "Unable to export workspace leads" }, { status: 403 });
    const unique = new Map<string, LeadRecord>();
    for (const result of results) for (const row of (result.data ?? []) as LeadRecord[]) unique.set(row.id, row);
    data = [...unique.values()];
  } else {
    const query = base();
    const { data: rows, error } = await query;
    if (error) return NextResponse.json({ error: "Unable to export workspace leads" }, { status: 403 });
    data = (rows ?? []) as LeadRecord[];
  }
  if (status && isLeadStatus(status)) data = data.filter((lead) => lead.status === status);
  if (category) data = data.filter((lead) => lead.category_id === category);
  const rows = dedupeLeads(data);
  return new NextResponse(leadsToCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="signaldsk-leads.csv"',
      "cache-control": "private, no-store",
    },
  });
}
