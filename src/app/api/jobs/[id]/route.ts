
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { toPublicJob } from "@/lib/job-status";

export async function GET(
  _request: Request,
  { params }: {
    params: Promise<{ id: string }>;
  }
) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  const { id } = await params;

  const { data, error } = await supabase
    .from("research_jobs")
    .select(
      "id,status,search_query,search_keywords,search_plan,records_found,records_added,result_class,result_reason,error_message,created_at,finished_at"
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Unable to check research status" },
      { status: 500 }
    );
  }

  if (!data) {
    return NextResponse.json(
      { error: "Research job not found" },
      { status: 404 }
    );
  }

  return NextResponse.json(
    toPublicJob(data),
    {
      headers: {
        "Cache-Control": "private, no-store",
      },
    }
  );
}
