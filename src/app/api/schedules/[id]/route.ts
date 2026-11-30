import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("enabled" in body) || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "enabled must be a boolean" }, { status: 400 });
  }
  const { id } = await params;
  const { data, error } = await supabase.from("schedules").update({ enabled: body.enabled }).eq("id", id).select("id,enabled").single();
  if (error) return NextResponse.json({ error: "Unable to update schedule; analyst access is required" }, { status: 403 });
  return NextResponse.json(data);
}
