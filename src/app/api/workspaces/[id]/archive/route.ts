import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { workspaceMemberIdSchema } from "@/lib/workspace-schema";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;
  if (!workspaceMemberIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace identifier." }, { status: 400 });
  }
  const { data, error } = await supabase.rpc("archive_workspace", { p_workspace_id: id });
  if (error) {
    const status = error.code === "42501" ? 403 : 500;
    return NextResponse.json({ error: status === 403 ? "Workspace administrator access is required." : "Could not archive workspace." }, { status });
  }
  if (!data) return NextResponse.json({ error: "Workspace was not found or is already archived." }, { status: 404 });
  return NextResponse.json({ archived: true });
}
