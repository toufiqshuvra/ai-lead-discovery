import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;
  const { data, error } = await supabase.rpc("retry_research_job", { p_job_id: id });
  if (error) return NextResponse.json({ error: "Unable to retry research job" }, { status: 500 });
  if (!data) {
    return NextResponse.json(
      { error: "Job is not retryable, its source is disabled, or you do not have analyst access." },
      { status: 409 },
    );
  }
  return NextResponse.json({ id, status: "queued" }, { status: 202 });
}
