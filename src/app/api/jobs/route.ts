import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("workspace_id" in body) || !("source_id" in body) ||
      typeof body.workspace_id !== "string" || typeof body.source_id !== "string") {
    return NextResponse.json({ error: "workspace_id and source_id are required" }, { status: 400 });
  }
  const { data: source } = await supabase.from("sources").select("id,workspace_id,enabled")
    .eq("id", body.source_id).eq("workspace_id", body.workspace_id).single();
  if (!source || !source.enabled) return NextResponse.json({ error: "An enabled source in this workspace is required" }, { status: 404 });
  const { data, error } = await supabase.from("research_jobs").insert({
    workspace_id: source.workspace_id,
    source_id: source.id,
    requested_by: user.id,
  }).select("id,status,created_at").single();
  if (error) return NextResponse.json({ error: "Unable to queue research; analyst access is required" }, { status: 403 });
  return NextResponse.json(data, { status: 202 });
}
