// Every status and the only changes allowed between them. Nothing else in the home sets a status.

export type JobStatus = "waiting" | "working" | "checking" | "asking" | "done" | "stopped" | "stuck";
export type RunStatus = "working" | "done" | "stopped" | "limit" | "stuck";

export const JOB_CHANGES: Record<JobStatus, readonly JobStatus[]> = {
  waiting: ["working", "stopped"],
  // working to working: handed out again, with a higher hand-over number.
  working: ["working", "waiting", "checking", "asking", "done", "stopped", "stuck"],
  // All results are made, and the reviewer looks at them. From here they can go back, to the user, or be done.
  checking: ["checking", "waiting", "asking", "done", "stopped"],
  // The user decides about a result that was sent back too often, or answers the lead's question.
  asking: ["waiting", "checking", "done", "stopped"],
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
