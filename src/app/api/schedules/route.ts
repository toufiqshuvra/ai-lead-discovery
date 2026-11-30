import { NextResponse } from "next/server";
import { scheduleInputSchema } from "@/lib/source-schema";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  const parsed = scheduleInputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid schedule" }, { status: 400 });
  const nextRunAt = new Date(Date.now() + parsed.data.interval_minutes * 60_000).toISOString();
  const { data, error } = await supabase.from("schedules").insert({
    ...parsed.data,
    enabled: true,
    next_run_at: nextRunAt,
    created_by: user.id,
  }).select("id,name,interval_minutes,next_run_at,enabled").single();
  if (error) return NextResponse.json({ error: "Unable to create schedule; check source and analyst access" }, { status: 403 });
  return NextResponse.json(data, { status: 201 });
}
