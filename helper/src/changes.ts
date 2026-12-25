// Changes to a client's live tools. An AI can only ask for one: that is kept with its result, and the user decides in the
// home. Once approved, one computer makes it, with the details the home kept. The home writes down "started" first, then
// this computer does, and only then is it sent, once. Whatever happens after that, it is never sent again from here.
import { holdsSecret } from "../../home/src/shared/secrets.ts";
import { MAX_CHANGES, MAX_DETAILS } from "../../home/src/shared/types.ts";
import type { Ending, Proposal } from "../../home/src/shared/types.ts";
import { NoAnswer, Refused, Removed } from "./client.ts";
import type { HomeClient } from "./client.ts";
import type { Connect } from "./connect.ts";
import type { State, Store } from "./store.ts";
import { ToolSays, problemWith } from "./tools.ts";
import type { Tool } from "./tools.ts";

/** The change this computer is at. asked: nothing was sent yet. sent: it is on its way, or was. over: only the home has to hear. */
export interface AtChange {
  id: number;
  step: "asked" | "sent" | "over";
  what: string;
  ending?: Omit<Ending, "change">;
}

const NOTED = "It is noted, and nothing has happened yet. The user is asked once this result is finished and checked, and you won't hear the answer in this step. Finish the result, and write that you asked for this, not that it was done.";

/** The tool as the AI gets it: using it only writes down what it wants. */
export function askingFor(t: Tool, wanted: Proposal[], hide: string[]): Tool {
  const { $defs, definitions, ...shape } = t.input;
  return {
    name: `ask_${t.name}`.slice(0, 50), id: t.id, asks: true,
    about: `Asks the user for this change. It isn't made now. What it would do: ${t.about}`,
    input: {
      properties: { why: { type: "string", description: "Why this change is needed, for the user, in one or two plain sentences." }, change: { type: "object", ...shape, additionalProperties: false } },
      required: ["why", "change"], ...($defs ? { $defs } : {}), ...(definitions ? { definitions } : {}),
    },
    async run({ why, change }) {
      if (typeof why !== "string" || !why.trim()) throw new ToolSays('Say in "why" why this change is needed.');
      const wrong = problemWith(t, change);
      if (wrong) throw new ToolSays(`${wrong} Nothing was noted.`);
      const input = change as Record<string, unknown>;
      if (holdsSecret(input, hide)) throw new ToolSays("The details seem to hold a key or password. A change can't have one, so nothing was noted.");
      if (JSON.stringify(input).length > MAX_DETAILS) throw new ToolSays("The details are too long, so nothing was noted. Ask for less at a time.");
      if (wanted.some((w) => w.tool === (t.id ?? t.name) && JSON.stringify(w.input) === JSON.stringify(input))) return NOTED;
      if (wanted.length >= MAX_CHANGES) throw new ToolSays(`One result can ask for at most ${MAX_CHANGES} changes, so this one wasn't noted.`);
      wanted.push({ tool: t.id ?? t.name, input, why: why.trim().slice(0, 1_000) });
      return NOTED;
    },
  };
}

export interface MakerParts {
  state: State;
  store: Store;
  client: Pick<HomeClient, "start" | "changed">;
  connect: Pick<Connect, "change" | "report">;
  say: (line: string) => void;
  retry: [number, number];
}

/** Makes approved changes, one at a time. */
export class Maker {
  private readonly parts: MakerParts;
  private stopping = false;
  private wake: () => void = () => {};

  constructor(parts: MakerParts) {
    this.parts = parts;
    const c = parts.state.change;
    // From before this start. Whether it was sent can't be known for sure any more, so it counts as if it was: after a
    // power cut even what this computer had written down last can be missing.
    if (c && c.step !== "over") this.end(c, { how: "unsure", said: "" });
  }

  get busy(): boolean {
    return !!this.parts.state.change;
  }

  take(id: number): void {
    this.parts.state.change = { id, step: "asked", what: "" };
    this.keep();
  }

  /** A change on its way is waited for, so its end is known. */
  stop(): void {
    this.stopping = true;
    if (this.parts.state.change?.step === "sent") this.parts.say("A change is being made. This computer waits for its answer before it stops, at most a few minutes.");
    this.wake();
  }

  /** From start to end. Without an answer from the home it is told again, until it hears. */
  async make(): Promise<void> {
    const { state, client, connect, say, retry } = this.parts;
    const c = state.change;
    if (!c) return;
    if (c.step === "asked") {
      let a;
      try {
        a = await client.start(c.id);
      } catch (e) {
        if (e instanceof Removed) throw e;
        if (!(e instanceof NoAnswer) && !(e instanceof Refused)) throw e;
      }
      if (a?.status === "moved") {
        state.change = null;
        return this.keep();
      }
      // The home may have written it down as started, but this computer didn't hear so. It hasn't sent anything.
      if (a?.status !== "go" || this.stopping) this.end(c, { how: "unsent", said: "" });
      else {
        c.step = "sent";
        c.what = a.what;
        this.keep();
        say(`Making a change you approved. ${a.what}.`);
        const ending = await connect.change(a.clientId, a.tool, a.input);
        say({ done: "The change was made.", failed: "The change didn't work.", unsure: "No clear answer came, so the change may or may not have been made. Look in the tool, then say so in your home." }[ending.how as string] ?? "The change wasn't made.");
        this.end(c, ending.how === "closed" ? { ...ending, report: await connect.report() } : ending);
      }
    }
    for (let wait = retry[0]; state.change; wait = Math.min(wait * 2, retry[1])) {
      try {
        await client.changed({ change: c.id, ...c.ending! });
        state.change = null;
        this.keep();
      } catch (e) {
        if (e instanceof Removed) throw e;
        // Kept on this computer, and told at the next start.
        if (this.stopping) return;
        await new Promise<void>((done) => {
          const t = setTimeout(done, wait);
          this.wake = () => (clearTimeout(t), done());
        });
      }
    }
  }

  private end(c: AtChange, ending: NonNullable<AtChange["ending"]>): void {
    c.step = "over";
    c.ending = ending;
    this.keep();
  }

  private keep(): void {
    this.parts.store.saveState(this.parts.state);
  }
}
