
import { describe, expect, it } from "vitest";

import {
  getJobStatusLabel,
  getRequestErrorMessage,
  getSafeActionError,
  toPublicJob,
} from "./job-status";

describe("public research job status", () => {
  it("removes raw diagnostic fields, preserving job identity and counts", () => {
    const result = toPublicJob({
      id: "job-1",
      status: "failed",
      records_added: 0,
      result_class: "worker_error",
      result_reason: "groq returned HTTP 400",
      error_message: "private diagnostics",
    });

    expect(result).toEqual({
      id: "job-1",
      status: "failed",
      records_added: 0,
      public_message:
        "Research could not be completed. Review the job history and retry if available.",
    });
  });

  it("does not show stale errors on active or completed jobs", () => {
    for (const status of [
      "queued",
      "running",
      "completed",
    ]) {
      expect(
        toPublicJob({
          status,
          error_message: "secret",
        }).public_message
      ).toBeNull();
    }
  });

  it("labels failed jobs with saved results without changing their database status", () => {
    const result = toPublicJob({
      status: "failed",
      records_added: 2,
    });

    expect(result.status).toBe("failed");

    expect(
      getJobStatusLabel(result)
    ).toBe("Partially completed");

    expect(result.public_message)
      .toContain("Some results were saved");
  });

  it("does not promise an automatic retry for pending or rate limited jobs", () => {
    for (const status of [
      "pending",
      "rate_limited",
    ]) {
      expect(
        toPublicJob({ status }).public_message
      ).not.toMatch(/automatically|will resume/i);
    }
  });

  it("maps unsupported and paused sources to actionable text", () => {
    expect(
      toPublicJob({
        status: "failed",
        error_message:
          "The configured API Anything read operation is not installed or supported: api:secret",
      }).public_message
    ).toBe(
      "The selected research source is no longer supported. Review its settings before running it again."
    );

    expect(
      toPublicJob({
        status: "blocked",
        result_class: "source_disabled",
      }).public_message
    ).toContain("paused");
  });

  it("keeps unknown errors private and allows known safe messages", () => {
    expect(
      getSafeActionError(
        new Error("secret"),
        "Could not retry research job."
      )
    ).toBe("Could not retry research job.");

    const message = getRequestErrorMessage(403);

    expect(
      getSafeActionError(
        new Error(message),
        "fallback"
      )
    ).toBe(message);

    expect(
      getSafeActionError(
        new Error("Enter a research query."),
        "fallback"
      )
    ).toBe("Enter a research query.");
  });
});
