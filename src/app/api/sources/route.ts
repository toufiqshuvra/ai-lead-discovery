import { NextResponse } from "next/server";
import { sourceInputSchema } from "@/lib/source-schema";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  const parsed = sourceInputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid source configuration" }, { status: 400 });
  const { data, error } = await supabase.from("sources").insert({
    ...parsed.data,
    category_id: parsed.data.category_id ?? null,
    terms_url: parsed.data.terms_url ?? null,
    created_by: user.id,
  }).select("id,name,site,operation,enabled").single();
  if (error) return NextResponse.json({ error: "Could not save source. Check workspace role and category." }, { status: 403 });
  return NextResponse.json(data, { status: 201 });
}
