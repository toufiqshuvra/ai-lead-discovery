import { describe, expect, it } from "vitest";
import {
  workspaceCategorySchema,
  workspaceCategoryUpdateSchema,
  workspaceCreateSchema,
  workspaceMemberEmailSchema,
  workspaceMemberInviteSchema,
  workspaceMemberRoleSchema,
  workspaceUpdateSchema,
} from "./workspace-schema";

describe("workspace management validation", () => {
  it("validates workspace names and bounded settings", () => {
    expect(workspaceCreateSchema.safeParse({ name: "Research Team" }).success).toBe(true);
    expect(workspaceCreateSchema.safeParse({ name: "x" }).success).toBe(false);
    expect(workspaceUpdateSchema.safeParse({
      name: "Research Team",
      description: "",
      ai_classification_criteria: "Prioritize funded academic research.",
    }).success).toBe(true);
    expect(workspaceUpdateSchema.safeParse({
      name: "Research Team",
      description: "",
      ai_classification_criteria: "x".repeat(20001),
    }).success).toBe(false);
  });

  it("validates workspace taxonomy fields and rejects empty updates", () => {
    expect(workspaceCategorySchema.safeParse({
      name: "Digital health",
      description: "",
      keywords: ["digital health", "clinical study"],
    }).success).toBe(true);
    expect(workspaceCategorySchema.safeParse({
      name: "Digital health",
      description: "",
      keywords: ["   "],
    }).success).toBe(false);
    expect(workspaceCategoryUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("restricts member management to valid emails and explicit workspace roles", () => {
    expect(workspaceMemberEmailSchema.safeParse("member@example.org").success).toBe(true);
    expect(workspaceMemberEmailSchema.safeParse("not-an-email").success).toBe(false);
    for (const role of ["admin", "analyst", "viewer"]) {
      expect(workspaceMemberRoleSchema.safeParse(role).success).toBe(true);
    }
    expect(workspaceMemberRoleSchema.safeParse("owner").success).toBe(false);
  });

  it("validates member invitations including the all-workspaces option", () => {
    expect(workspaceMemberInviteSchema.safeParse({
      email: "member@example.org",
      role: "analyst",
      all_workspaces: true,
    }).success).toBe(true);
    expect(workspaceMemberInviteSchema.safeParse({
      email: "member@example.org",
      role: "analyst",
      all_workspaces: "yes",
    }).success).toBe(false);
  });
});
