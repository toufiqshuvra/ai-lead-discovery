import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "A JSON request body is required" }, { status: 400 });
  }
  const payload = body as Record<string, unknown>;
  if (typeof payload.workspace_id !== "string") {
    return NextResponse.json({ error: "workspace_id is required" }, { status: 400 });
  }

  const hasSource = Object.hasOwn(payload, "source_id");
  const hasQuery = Object.hasOwn(payload, "search_query");
  if (hasSource === hasQuery ||
      (hasSource && typeof payload.source_id !== "string") ||
      (hasQuery && typeof payload.search_query !== "string") ||
      Object.keys(payload).some((key) => !["workspace_id", "source_id", "search_query"].includes(key))) {
    return NextResponse.json({ error: "Provide exactly one source_id or search_query" }, { status: 400 });
  }
  const searchQuery = hasQuery ? (payload.search_query as string).trim() : null;
  if (searchQuery !== null && (searchQuery.length < 3 || searchQuery.length > 500)) {
    return NextResponse.json({ error: "Search queries must be between 3 and 500 characters" }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("request_research_job", {
    p_workspace_id: payload.workspace_id,
    p_source_id: hasSource ? payload.source_id : null,
    p_search_query: searchQuery,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500;
    return NextResponse.json({ error: status === 403 ? "Analyst access to this workspace is required" : "Unable to queue research" }, { status });
  }
  const job = Array.isArray(data) ? data[0] : data;
  if (!job) return NextResponse.json({ error: "Unable to queue research" }, { status: 500 });
  return NextResponse.json(job, { status: 202 });
}
