import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { workspaceCreateSchema } from "@/lib/workspace-schema";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = workspaceCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid workspace details" }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("create_workspace", {
    p_name: parsed.data.name,
    p_description: parsed.data.description,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500;
    return NextResponse.json({ error: status === 500 ? "Could not create workspace." : error.message }, { status });
  }
  return NextResponse.json(data, { status: 201 });
}
