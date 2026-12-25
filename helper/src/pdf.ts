// The text of a PDF from the web. Such a file can be made to use up a computer, so it is read in a thread of its own,
// with little memory and little time.
import { Worker as Thread } from "node:worker_threads";
import { ToolSays } from "./tools.ts";

export interface PdfText {
  title: string;
  text: string;
  /** There is more in it. */
  cut: boolean;
}

export const PDF_MS = 15_000;
const MAX_TEXT = 1_000_000;
const MAX_PAGES = 1_000;

export function readPdf(bytes: Uint8Array, signal: AbortSignal, ms = PDF_MS): Promise<PdfText> {
  return new Promise((done, failed) => {
    if (signal.aborted) return failed(signal.reason);
    const thread = new Thread(new URL("./pdf-text.ts", import.meta.url), {
      workerData: { bytes, maxText: MAX_TEXT, maxPages: MAX_PAGES }, env: {}, resourceLimits: { maxOldGenerationSizeMb: 256 },
      // What it prints is about drawing, which it never does.
      stdout: true, stderr: true,
    });
    const end = (say: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      void thread.terminate();
      say();
    };
    const no = (why: string) => end(() => failed(new ToolSays(why)));
    const stop = () => end(() => failed(signal.reason));
    const timer = setTimeout(() => no("This PDF takes too long to read. Use another source."), ms);
    signal.addEventListener("abort", stop, { once: true });
    thread.once("message", (m: PdfText | { problem: "password" | "broken" }) => {
      if ("problem" in m) no(m.problem === "password" ? "This PDF has a password, so it can't be read." : "This PDF is damaged, so it can't be read.");
      else end(() => done(m));
    });
    // Out of memory, for example.
    thread.once("error", () => no("This PDF can't be read. Use another source."));
  });
}
