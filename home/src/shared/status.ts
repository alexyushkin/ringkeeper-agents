// Every status and the only changes allowed between them. Nothing else in the home sets a status.

export type JobStatus = "waiting" | "working" | "done" | "stopped" | "stuck";
export type RunStatus = "working" | "done" | "stopped" | "limit" | "stuck";

export const JOB_CHANGES: Record<JobStatus, readonly JobStatus[]> = {
  waiting: ["working", "stopped"],
  // working to working: handed out again, with a higher hand-over number.
  working: ["working", "waiting", "done", "stopped", "stuck"],
  done: [],
  stopped: [],
  stuck: [],
};

export const RUN_CHANGES: Record<RunStatus, readonly RunStatus[]> = {
  working: ["done", "stopped", "limit", "stuck"],
  done: [],
  stopped: [],
  limit: [],
  stuck: [],
};
