// Every status and the only changes allowed between them. Nothing else in the home sets a status.

export type JobStatus = "waiting" | "working" | "checking" | "asking" | "changing" | "done" | "stopped" | "stuck";
/** deleted: the user took it away. Only its number and what guards against doing something twice are left. */
export type RunStatus = "working" | "done" | "stopped" | "limit" | "stuck" | "deleted";

export const JOB_CHANGES: Record<JobStatus, readonly JobStatus[]> = {
  // To done: the home wrote the last answer itself, because no AI could.
  waiting: ["working", "done", "stopped"],
  // working to working: handed out again, with a higher hand-over number.
  working: ["working", "waiting", "checking", "asking", "changing", "done", "stopped", "stuck"],
  // All results are made, and the reviewer looks at them. From here they can go back, to the user, or be done.
  checking: ["checking", "waiting", "asking", "changing", "done", "stopped"],
  // The user decides about a result that was sent back too often or about a change, or answers the lead's question.
  asking: ["waiting", "checking", "changing", "done", "stopped"],
  // Everything is decided. The job is done once the approved changes are made.
  changing: ["asking", "done", "stopped"],
  done: [],
  // Only when the user lets the whole work go on: to what it was at, as far as its results say.
  stopped: ["waiting", "checking", "asking"],
  stuck: ["waiting"],
};

/** planned: part of a result that hasn't passed yet. unsure: it may have gone through. dropped: nobody will make it. */
export type ChangeState = "planned" | "asked" | "approved" | "started" | "unsure" | "done" | "failed" | "declined" | "dropped";

/** Only the user's button leads from asked to approved, and only approved leads to started. Straight from planned to
 * approved goes only a save the user ticked to go in without a question, once the reviewer passed its result. */
export const CHANGE_CHANGES: Record<ChangeState, readonly ChangeState[]> = {
  planned: ["asked", "approved", "dropped"],
  asked: ["approved", "declined", "dropped"],
  // To asked: nobody could use the approval in time.
  approved: ["started", "asked", "dropped"],
  // To approved and asked: the computer is sure that it never sent it.
  started: ["done", "failed", "unsure", "approved", "asked", "dropped"],
  // The computer's own answer can still arrive. Otherwise the user looks and says.
  unsure: ["done", "failed", "approved", "asked", "dropped"],
  // Only where the user said so and the computer's answer arrives after that.
  done: ["failed"],
  failed: ["done"],
  declined: [],
  // Only where it was dropped because the work ended, and the user lets it go on. Then the user is asked again.
  dropped: ["planned"],
};

export const RUN_CHANGES: Record<RunStatus, readonly RunStatus[]> = {
  working: ["done", "stopped", "limit", "stuck"],
  done: ["deleted"],
  // Back to working: only by the user's button.
  stopped: ["working", "deleted"],
  limit: ["working", "deleted"],
  stuck: ["working", "deleted"],
  deleted: [],
};
