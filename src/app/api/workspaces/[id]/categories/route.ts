import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { workspaceCategorySchema, workspaceMemberIdSchema } from "@/lib/workspace-schema";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;
  if (!workspaceMemberIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace identifier." }, { status: 400 });
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = workspaceCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid taxonomy category" }, { status: 400 });
  }

  const { data, error } = await supabase.from("categories")
    .insert({ ...parsed.data, workspace_id: id })
    .select("id,workspace_id,name,description,keywords,active")
    .maybeSingle();
  if (error) {
    if (error.code === "23505") return NextResponse.json({ error: "A category with that name already exists in this workspace." }, { status: 409 });
    return NextResponse.json({ error: "Could not add category; workspace administrator access is required." }, { status: 403 });
  }
  return NextResponse.json(data, { status: 201 });
}
