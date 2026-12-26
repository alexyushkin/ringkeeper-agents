// What the tray and the window say about the helper, in one place, so they never say different things.
import type { Now } from "../../helper/src/desk.ts";
import type { UpdateShown } from "./updates.ts";

export interface Status {
  /** on: all is well. look: the user has to look at something. off: nothing is done here now. */
  is: "on" | "look" | "off";
  title: string;
  more: string;
}

/** How far the user is, for their own AI app. Nothing secret: no address, name or key. */
export function aiStage(now: Now | null, system: string): string {
  const computer = system === "darwin" ? "Mac" : "Windows computer";
  const next = now?.home ? "It is added to my home." : "It isn't added to my home yet, so that is next. Ask me first if I already have a home.";
  return `Help me go on with setting up Ringkeeper Agents. The app is installed on this ${computer}. ${next}`;
}

/** `failed`: how often in a row the helper stopped before it said anything. */
export function statusOf(now: Now | null, failed = 0): Status {
  if (!now && failed >= 3) return { is: "look", title: "The helper can't start", more: "It keeps trying. If this doesn't go away, install Ringkeeper Agents again. Nothing is lost by that." };
  if (!now) return { is: "off", title: "Starting", more: "" };
  if (!now.home) return now.problem ? { is: "look", title: "Not added to a home", more: now.problem } : { is: "off", title: "Not added to a home yet", more: "Add this computer to your home, and your teams can work here." };
  if (!now.on) return { is: "off", title: "Off", more: "Work for this computer waits in your home until you start the helper." };
  if (!now.working) return { is: "look", title: "Waiting", more: now.problem };
  if (now.reached === false) return { is: "look", title: "Can't reach your home", more: "It keeps trying. Finished work is kept on this computer and sent later." };
  const wrong = now.ais.filter((a) => a.wrong);
  if (wrong.length) return { is: "look", title: wrong.length === now.ais.length ? "Can't work now" : now.jobs.length ? "Working, but one AI needs you" : "One AI needs you", more: wrong[0].wrong };
  if (now.change) return { is: "on", title: "Making a change you approved", more: "" };
  if (now.jobs.length) return { is: "on", title: now.jobs.length === 1 ? "Working on 1 job" : `Working on ${now.jobs.length} jobs`, more: "" };
  if (now.reached === null) return { is: "on", title: "Starting", more: "" };
  return { is: "on", title: "Ready", more: "It starts by itself when there is work." };
}

/** What the bottom of the window says about this version and a newer one, and what can be pressed right there. */
export function versionWords(version: string, u: UpdateShown): { text: string; press: "" | "check" | "install" | "get" } {
  const here = `Version ${version}.`;
  if (u.is === "ready") return { text: `${here} Version ${u.version} is ready.`, press: "install" };
  if (u.is === "by-hand") return { text: `${here} There is a version ${u.version}. This one can't update itself.`, press: "get" };
  if (u.is === "coming") return { text: `${here} Version ${u.version} is being fetched. In a few minutes the button to update shows up right here.`, press: "" };
  if (u.is === "looking") return { text: `${here} Looking for a newer one…`, press: "" };
  return { text: `${here}${u.is === "newest" ? " It is the newest." : u.is === "failed" ? " Couldn't look for a newer one. Check your internet." : ""}`, press: "check" };
}
