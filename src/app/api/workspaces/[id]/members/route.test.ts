import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { POST } from "./route";

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

const mockedCreateClient = vi.mocked(createClient);
const workspaceId = "550e8400-e29b-41d4-a716-446655440000";

function request(body: unknown) {
  return new Request(`http://localhost/api/workspaces/${workspaceId}/members`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function context() {
  return { params: Promise.resolve({ id: workspaceId }) };
}

function clientWithRpc(rpc: ReturnType<typeof vi.fn>) {
  return {
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1", email: "admin@example.org" } } }) },
    rpc,
  };
}

describe("workspace member POST API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("adds an existing registered user as a workspace member", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    mockedCreateClient.mockResolvedValue(clientWithRpc(rpc) as never);

    const response = await POST(request({ email: "member@example.org", role: "analyst" }), context());

    expect(response.status).toBe(201);
    expect(rpc).toHaveBeenCalledWith("add_workspace_member", {
      p_workspace_id: workspaceId,
      p_email: "member@example.org",
      p_role: "analyst",
    });
  });

  it("rejects unauthorized callers", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "42501" } });
    mockedCreateClient.mockResolvedValue(clientWithRpc(rpc) as never);

    const response = await POST(request({ email: "member@example.org", role: "viewer" }), context());

    expect(response.status).toBe(403);
  });

  it("returns 401 when authentication is missing", async () => {
    mockedCreateClient.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
      rpc: vi.fn(),
    } as never);

    const response = await POST(request({ email: "member@example.org", role: "viewer" }), context());

    expect(response.status).toBe(401);
  });

  it("returns 404 for a missing workspace", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "P0002", message: "Workspace not found" } });
    mockedCreateClient.mockResolvedValue(clientWithRpc(rpc) as never);

    const response = await POST(request({ email: "member@example.org", role: "viewer" }), context());

    expect(response.status).toBe(404);
  });

  it("returns 409 for an existing membership", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: false, error: null });
    mockedCreateClient.mockResolvedValue(clientWithRpc(rpc) as never);

    const response = await POST(request({ email: "member@example.org", role: "viewer" }), context());

    expect(response.status).toBe(409);
  });

  it("allows an all-workspaces grant only through the guarded RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { added: 2, skipped: 0, workspace_count: 2 },
      error: null,
    });
    mockedCreateClient.mockResolvedValue(clientWithRpc(rpc) as never);

    const response = await POST(request({
      email: "member@example.org",
      role: "analyst",
      all_workspaces: true,
    }), context());

    expect(response.status).toBe(201);
    expect(rpc).toHaveBeenCalledWith("grant_workspace_member_all_workspaces", {
      p_email: "member@example.org",
      p_role: "analyst",
    });
  });

  it("validates missing fields and workspace IDs", async () => {
    mockedCreateClient.mockResolvedValue(clientWithRpc(vi.fn()) as never);

    const invalidRequest = await POST(request({ email: "not-an-email", role: "owner" }), context());
    expect(invalidRequest.status).toBe(400);

    const invalidContext = { params: Promise.resolve({ id: "not-a-uuid" }) };
    const validRequest = await POST(request({ email: "member@example.org", role: "viewer" }), invalidContext);
    expect(validRequest.status).toBe(400);
  });
});
