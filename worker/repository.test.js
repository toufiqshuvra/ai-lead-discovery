import { describe, expect, it, vi } from "vitest";
import { createRepository } from "./repository.mjs";

describe("worker scheduling repository", () => {
  it("asks the atomic due-schedule RPC to enqueue a bounded batch", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 2, error: null });
    const repository = createRepository({ rpc });
    await expect(repository.enqueueDueSchedules(7)).resolves.toBe(2);
    expect(rpc).toHaveBeenCalledWith("enqueue_due_schedules", { p_limit: 7 });
  });

  it("claims a bounded job batch through the atomic RPC", async () => {
    const jobs = [{ id: "job-1" }];
    const rpc = vi.fn().mockResolvedValue({ data: jobs, error: null });
    const repository = createRepository({ rpc });
    await expect(repository.claimJobs(4)).resolves.toEqual(jobs);
    expect(rpc).toHaveBeenCalledWith("claim_research_jobs", { p_limit: 4 });
  });

  it("surfaces schedule RPC errors rather than silently skipping due work", async () => {
    const repository = createRepository({ rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "database offline" } }) });
    await expect(repository.enqueueDueSchedules(2)).rejects.toThrow("database offline");
  });
});
