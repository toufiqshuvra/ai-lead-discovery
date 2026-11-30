import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("draft" in body) || typeof body.draft !== "string" || body.draft.length > 12000) {
    return NextResponse.json({ error: "Draft must be text no longer than 12,000 characters" }, { status: 400 });
  }
  const { id } = await params;
  const { data, error } = await supabase.from("opportunities")
    .update({ outreach_draft: body.draft })
    .eq("id", id)
    .select("id,outreach_draft")
    .single();
  if (error) return NextResponse.json({ error: "Unable to save draft; analyst access is required" }, { status: 403 });
  return NextResponse.json(data);
}
