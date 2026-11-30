import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { workspaceCategoryUpdateSchema, workspaceMemberIdSchema } from "@/lib/workspace-schema";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; categoryId: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id, categoryId } = await params;
  if (!workspaceMemberIdSchema.safeParse(id).success || !workspaceMemberIdSchema.safeParse(categoryId).success) {
    return NextResponse.json({ error: "Invalid workspace or category identifier." }, { status: 400 });
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = workspaceCategoryUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid category update" }, { status: 400 });
  }

  const { data, error } = await supabase.from("categories")
    .update(parsed.data)
    .eq("id", categoryId)
    .eq("workspace_id", id)
    .select("id,workspace_id,name,description,keywords,active")
    .maybeSingle();
  if (error) {
    if (error.code === "23505") return NextResponse.json({ error: "A category with that name already exists in this workspace." }, { status: 409 });
    return NextResponse.json({ error: "Could not update category; workspace administrator access is required." }, { status: 403 });
  }
  if (!data) return NextResponse.json({ error: "Category not found in this workspace." }, { status: 404 });
  return NextResponse.json(data);
}
