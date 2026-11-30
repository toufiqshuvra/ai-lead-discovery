import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("body" in body) || typeof body.body !== "string" || !body.body.trim() || body.body.length > 10000) {
    return NextResponse.json({ error: "A note between 1 and 10,000 characters is required" }, { status: 400 });
  }
  const { id } = await params;
  const { data: lead, error: leadError } = await supabase.from("opportunities")
    .select("id,workspace_id").eq("id", id).single();
  if (leadError || !lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

  const { data, error } = await supabase.from("lead_notes").insert({
    opportunity_id: lead.id,
    workspace_id: lead.workspace_id,
    author_id: user.id,
    body: body.body.trim(),
  }).select("id,body,created_at").single();
  if (error) return NextResponse.json({ error: "Unable to save note" }, { status: 403 });
  return NextResponse.json(data, { status: 201 });
}
