// Reads one PDF, in a thread of its own that src/pdf.ts starts and limits. It gets only the PDF's bytes.
// The reading is done by Mozilla's PDF.js (home/public/pdf, Apache License 2.0), the same copy the page in the browser uses.
import { parentPort, workerData } from "node:worker_threads";

const FROM = new URL("../../home/public/pdf/", import.meta.url).href;
const { bytes, maxText, maxPages } = workerData as { bytes: Uint8Array; maxText: number; maxPages: number };
// Only drawing a page needs the real one, and nothing is drawn here.
Object.assign(globalThis, { DOMMatrix: class {} });
Object.assign(globalThis, { pdfjsWorker: await import(`${FROM}pdf.worker.min.mjs`) });
const pdf = await import(`${FROM}pdf.min.mjs`);

try {
  const doc = await pdf.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const title: unknown = (await doc.getMetadata().catch(() => null))?.info?.Title;
  const pages: string[] = [];
  let long = 0;
  let n = 1;
  for (; n <= Math.min(doc.numPages, maxPages) && long < maxText; n++) {
    const page = await doc.getPage(n);
    const items = (await page.getTextContent()).items as { str?: string; hasEOL?: boolean }[];
    const text = items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("").replace(/[\0-\x08\x0b-\x1f]/g, " ").trim();
    page.cleanup();
    if (!text) continue;
    pages.push(`[Page ${n}]\n${text}`);
    long += text.length;
  }
  parentPort!.postMessage({ title: typeof title === "string" ? title.slice(0, 300) : "", text: pages.join("\n\n").slice(0, maxText), cut: n <= doc.numPages || long > maxText });
} catch (e) {
  // Only the kind of problem. Its words can come from the file.
  parentPort!.postMessage({ problem: (e as Error).name === "PasswordException" ? "password" : "broken" });
}
