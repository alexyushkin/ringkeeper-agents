// What can be wrong with an AI on one computer. It is that computer's problem, never the job's.

export const TROUBLES = ["signed_out", "missing", "key_refused", "unsafe"] as const;
export type Trouble = (typeof TROUBLES)[number];

export const isTrouble = (v: unknown): v is Trouble => (TROUBLES as readonly unknown[]).includes(v);

/** What is wrong and what to do about it. Written here, never taken from what the AI said. */
export function troubleText(what: Trouble, ai: string, computer: string): string {
  if (what === "signed_out") return `${ai} is signed out on ${computer}. Sign in to it there`;
  if (what === "missing") return `${ai} can't be started on ${computer}. Install it there`;
  if (what === "unsafe") return `${ai} isn't set up safely on ${computer}. Change what the helper's window says there`;
  return `The key for ${ai} on ${computer} was refused. Put a working one there`;
}

/** What is wrong with Ringkeeper Connect on one computer. The words of Connect itself stay there. */
export function linkText(what: "closed" | "client", client: string, computer: string): string {
  if (what === "closed") return `Ringkeeper Connect isn't open on ${computer}. Open it there`;
  return `Ringkeeper Connect on ${computer} doesn't let ${client} be used. The helper's window there says why`;
}
