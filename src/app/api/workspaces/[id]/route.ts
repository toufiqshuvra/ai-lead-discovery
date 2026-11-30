import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { workspaceMemberIdSchema, workspaceUpdateSchema } from "@/lib/workspace-schema";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;
  if (!workspaceMemberIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace identifier." }, { status: 400 });
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = workspaceUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid workspace settings" }, { status: 400 });
  }

  const { data, error } = await supabase.from("workspaces")
    .update(parsed.data)
    .eq("id", id)
    .is("archived_at", null)
    .select("id,slug,name,description,ai_classification_criteria,archived_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Workspace settings could not be saved; administrator access is required." }, { status: 403 });
  if (!data) return NextResponse.json({ error: "Workspace not found or archived." }, { status: 404 });
  return NextResponse.json(data);
}
