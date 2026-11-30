import { NextResponse } from "next/server";
import { sourceInputSchema } from "@/lib/source-schema";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  const { id } = await params;

  if (body && typeof body === "object" && "archived" in body && body.archived === true) {
    const { data, error } = await supabase.from("sources")
      .update({ enabled: false, archived_at: new Date().toISOString() })
      .eq("id", id)
      .is("archived_at", null)
      .select("id,archived_at")
      .maybeSingle();
    if (error) return NextResponse.json({ error: "Unable to archive source; analyst access is required" }, { status: 403 });
    if (!data) return NextResponse.json({ error: "Source not found or already archived" }, { status: 404 });
    return NextResponse.json(data);
  }

  if (body && typeof body === "object" && "enabled" in body && typeof body.enabled === "boolean" &&
      Object.keys(body).length === 1) {
    const { data, error } = await supabase.from("sources")
      .update({ enabled: body.enabled })
      .eq("id", id)
      .is("archived_at", null)
      .select("id,enabled")
      .maybeSingle();
    if (error) return NextResponse.json({ error: "Unable to update source; analyst access is required" }, { status: 403 });
    if (!data) return NextResponse.json({ error: "Source not found or archived" }, { status: 404 });
    return NextResponse.json(data);
  }

  const parsed = sourceInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid source configuration" }, { status: 400 });
  }

  const { workspace_id, ...configuration } = parsed.data;
  const { data, error } = await supabase.from("sources")
    .update({
      ...configuration,
      category_id: configuration.category_id ?? null,
      terms_url: configuration.terms_url ?? null,
    })
    .eq("id", id)
    .eq("workspace_id", workspace_id)
    .is("archived_at", null)
    .select("id,workspace_id,name,site,operation,arguments,provider,enabled,terms_url")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Unable to update source; analyst access is required" }, { status: 403 });
  if (!data) return NextResponse.json({ error: "Source not found or workspace mismatch" }, { status: 404 });
  return NextResponse.json(data);
}
