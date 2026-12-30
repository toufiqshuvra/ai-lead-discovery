
/** Public job presentation. Never return provider diagnostics as display text. */
type JobDiagnostics = {
  status: string;
  records_added?: number | null;
  result_class?: string | null;
  result_reason?: string | null;
  error_message?: string | null;
};

type PublicJobStatus = {
  status: string;
  records_added?: number | null;
};

export function getJobStatusLabel(job: PublicJobStatus): string {
  switch (job.status) {
    case "queued":
      return "Queued";

    case "running":
      return "In progress";

    case "completed":
      return "Completed";

    case "failed":
      return (job.records_added ?? 0) > 0
        ? "Partially completed"
        : "Failed";

    case "blocked":
      return "Needs attention";

    case "rate_limited":
      return "Temporarily unavailable";

    case "pending":
      return "Awaiting results";

    default:
      return "Status unavailable";
  }
}

function getPublicJobMessage(job: JobDiagnostics): string | null {
  const code = job.result_class;
  const reason = job.result_reason ?? "";
  const error = job.error_message ?? "";
  const saved = (job.records_added ?? 0) > 0;

  if (
    job.status === "queued" ||
    job.status === "running" ||
    job.status === "completed"
  ) {
    return null;
  }

  if (job.status === "failed" && saved) {
    return "Some results were saved, but research could not be fully completed. Review the available results before retrying.";
  }

  if (job.status === "rate_limited") {
    return "The research service is temporarily busy. Check the job history before trying again later.";
  }

  if (job.status === "pending") {
    return "The research source did not return a final result. Check the job history for updates.";
  }

  if (job.status === "blocked" || job.status === "failed") {
    if (code === "workspace_archived") {
      return "This workspace is archived. Contact your workspace administrator.";
    }

    if (code === "source_disabled") {
      return "This research source is unavailable or paused. Review its settings.";
    }

    if (
      [reason, error].some((text) =>
        text.startsWith(
          "The configured API Anything read operation is not installed or supported"
        )
      )
    ) {
      return "The selected research source is no longer supported. Review its settings before running it again.";
    }

    if (code === "research_sources_failed") {
      return "We could not retrieve results from the selected sources. Try another source or try again later.";
    }

    if (job.status === "blocked") {
      return "This research requires attention. Review the source settings or contact your workspace administrator.";
    }

    return "Research could not be completed. Review the job history and retry if available.";
  }

  return "We could not determine the research status. Refresh the page to check again.";
}

export function toPublicJob<T extends JobDiagnostics>(job: T) {
  const {
    result_class,
    result_reason,
    error_message,
    ...publicFields
  } = job;

  return {
    ...publicFields,

    public_message: getPublicJobMessage({
      status: job.status,
      records_added: job.records_added,
      result_class,
      result_reason,
      error_message,
    }),
  };
}

export function getRequestErrorMessage(status: number): string {
  switch (status) {
    case 400:
    case 422:
      return "Please review the information you entered and try again.";

    case 401:
      return "Your session has expired. Please sign in again.";

    case 403:
      return "You do not have permission to perform this action.";

    case 404:
      return "The requested item could not be found.";

    case 409:
      return "This action cannot be completed in the current state. Refresh and check again.";

    case 429:
      return "The service is temporarily busy. Please try again later.";

    default:
      return "We could not complete your request. Please try again.";
  }
}

export function getSafeActionError(
  error: unknown,
  fallback: string
): string {
  const allowed = [
    "Arguments must be a valid JSON object.",
    "Enter a research query.",
    "Your session is invalid. Please sign in again.",

    ...[400, 401, 403, 404, 409, 422, 429, 500]
      .map(getRequestErrorMessage),
  ];

  return error instanceof Error &&
    allowed.includes(error.message)
      ? error.message
      : fallback;
}
