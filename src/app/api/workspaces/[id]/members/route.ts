import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  workspaceMemberEmailSchema,
  workspaceMemberIdSchema,
  workspaceMemberRoleSchema,
} from "@/lib/workspace-schema";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;
  if (!workspaceMemberIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace identifier." }, { status: 400 });
  }
  const { data, error } = await supabase.rpc("list_workspace_members", { p_workspace_id: id });
  if (error) {
    const status = error.code === "42501" ? 403 : 500;
    return NextResponse.json({ error: status === 403 ? "Workspace administrator access is required." : "Could not load workspace members." }, { status });
  }
  return NextResponse.json(data ?? []);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;
  if (!workspaceMemberIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace identifier." }, { status: 400 });
  }
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("email" in body) || !("role" in body)) {
    return NextResponse.json({ error: "A member email and role are required." }, { status: 400 });
  }
  const email = workspaceMemberEmailSchema.safeParse(body.email);
  const role = workspaceMemberRoleSchema.safeParse(body.role);
  if (!email.success || !role.success) {
    return NextResponse.json({ error: "Enter a valid account email and workspace role." }, { status: 400 });
  }

  const { error } = await supabase.rpc("add_workspace_member", {
    p_workspace_id: id,
    p_email: email.data,
    p_role: role.data,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : error.code === "23505" ? 409 : 400;
    const message = status === 403 ? "Workspace administrator access is required."
      : status === 404 ? "No registered account matches that email address."
      : status === 409 ? "That account is already a workspace member."
      : "Could not add that workspace member.";
    return NextResponse.json({ error: message }, { status });
  }
  return NextResponse.json({ added: true }, { status: 201 });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;
  if (!workspaceMemberIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace identifier." }, { status: 400 });
  }
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("user_id" in body) || !("role" in body)) {
    return NextResponse.json({ error: "A member and role are required." }, { status: 400 });
  }
  const memberId = workspaceMemberIdSchema.safeParse(body.user_id);
  const role = workspaceMemberRoleSchema.safeParse(body.role);
  if (!memberId.success || !role.success) {
    return NextResponse.json({ error: "Invalid member or workspace role." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("set_workspace_member_role", {
    p_workspace_id: id,
    p_user_id: memberId.data,
    p_role: role.data,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "23514" ? 409 : 400;
    const message = status === 403 ? "Workspace administrator access is required."
      : status === 409 ? "The workspace must retain at least one administrator."
      : "Could not change the workspace role.";
    return NextResponse.json({ error: message }, { status });
  }
  if (!data) return NextResponse.json({ error: "Workspace member not found." }, { status: 404 });
  return NextResponse.json({ updated: true });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;
  if (!workspaceMemberIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace identifier." }, { status: 400 });
  }
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("user_id" in body)) {
    return NextResponse.json({ error: "A member is required." }, { status: 400 });
  }
  const memberId = workspaceMemberIdSchema.safeParse(body.user_id);
  if (!memberId.success) return NextResponse.json({ error: "Invalid member." }, { status: 400 });

  const { data, error } = await supabase.rpc("remove_workspace_member", {
    p_workspace_id: id,
    p_user_id: memberId.data,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "23514" ? 409 : 400;
    const message = status === 403 ? "Workspace administrator access is required."
      : status === 409 ? "The workspace must retain at least one administrator."
      : "Could not remove the workspace member.";
    return NextResponse.json({ error: message }, { status });
  }
  if (!data) return NextResponse.json({ error: "Workspace member not found." }, { status: 404 });
  return NextResponse.json({ removed: true });
}
