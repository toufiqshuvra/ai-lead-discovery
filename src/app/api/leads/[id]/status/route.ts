import { NextResponse } from "next/server";
import { isLeadStatus } from "@/lib/lead-domain";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("status" in body) || !isLeadStatus(body.status)) {
    return NextResponse.json({ error: "A valid lead status is required" }, { status: 400 });
  }
  const { id } = await params;
  const { data, error } = await supabase
    .from("opportunities")
    .update({ status: body.status })
    .eq("id", id)
    .select("id,status")
    .single();
  if (error) return NextResponse.json({ error: "Unable to update lead status" }, { status: 403 });
  return NextResponse.json(data);
}
