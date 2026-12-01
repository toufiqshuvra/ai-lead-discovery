import { z } from "zod";

export const workspaceCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(2000).default(""),
});

export const workspaceUpdateSchema = workspaceCreateSchema.extend({
  ai_classification_criteria: z.string().max(20000),
});

export const workspaceCategorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(2000).default(""),
  keywords: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  active: z.boolean().default(true),
});

export const workspaceCategoryUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().max(2000).optional(),
  keywords: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  active: z.boolean().optional(),
}).refine(
  (value) => Object.values(value).some((item) => item !== undefined),
  "Provide at least one category field to update.",
);

export const workspaceMemberEmailSchema = z.string().trim().email().max(320);
export const workspaceMemberRoleSchema = z.enum(["admin", "analyst", "viewer"]);
export const workspaceMemberIdSchema = z.string().uuid();

export const workspaceMemberInviteSchema = z.object({
  email: workspaceMemberEmailSchema,
  role: workspaceMemberRoleSchema,
  all_workspaces: z.boolean().optional().default(false),
}).strict();
