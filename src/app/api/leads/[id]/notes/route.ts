import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("body" in body) || typeof body.body !== "string" || !body.body.trim() || body.body.length > 10000) {
    return NextResponse.json({ error: "A note between 1 and 10,000 characters is required" }, { status: 400 });
  }
  const { id } = await params;
  const { data: lead, error: leadError } = await supabase.from("opportunities")
    .select("id,workspace_id").eq("id", id).single();
  if (leadError || !lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

  const { data, error } = await supabase.from("lead_notes").insert({
    opportunity_id: lead.id,
    workspace_id: lead.workspace_id,
    author_id: user.id,
    body: body.body.trim(),
  }).select("id,body,author_id,created_at,updated_at").single();
  if (error) return NextResponse.json({ error: "Unable to save note" }, { status: 403 });
  return NextResponse.json(data, { status: 201 });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient();

  const { data: { user } } =
    await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  const body: unknown =
    await request.json().catch(() => null);

  if (
    !body ||
    typeof body !== "object" ||
    !("note_id" in body) ||
    typeof body.note_id !== "string" ||
    !("body" in body) ||
    typeof body.body !== "string" ||
    !body.body.trim() ||
    body.body.length > 10000
  ) {
    return NextResponse.json(
      { error: "A valid note ID and note content are required" },
      { status: 400 }
    );
  }

  const { id } = await params;

  const { data, error } = await supabase
    .from("lead_notes")
    .update({
      body: body.body.trim(),
    })
    .eq("id", body.note_id)
    .eq("opportunity_id", id)
    .select("id,body,created_at,updated_at")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Unable to update note" },
      { status: 403 }
    );
  }

  if (!data) {
    return NextResponse.json(
      { error: "Note not found or access denied" },
      { status: 404 }
    );
  }

  return NextResponse.json(data);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient();

  const { data: { user } } =
    await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  const body: unknown =
    await request.json().catch(() => null);

  if (
    !body ||
    typeof body !== "object" ||
    !("note_id" in body) ||
    typeof body.note_id !== "string" ||
    !body.note_id.trim()
  ) {
    return NextResponse.json(
      { error: "A valid note ID is required" },
      { status: 400 }
    );
  }

  const { id } = await params;

  const { data, error } = await supabase
    .from("lead_notes")
    .delete()
    .eq("id", body.note_id)
    .eq("opportunity_id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Unable to delete note" },
      { status: 403 }
    );
  }

  if (!data) {
    return NextResponse.json(
      { error: "Note not found or access denied" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    message: "Note deleted successfully",
  });
}
