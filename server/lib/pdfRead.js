/* Reading a stranger's PDF without letting it hold up everyone else.
 *
 * pdfText.js is bounded, but it is still tens of milliseconds of work on a
 * file somebody else wrote. So each one is read in its own short-lived worker,
 * with its own memory limit, at most AT_ONCE for the whole server, and the
 * worker is ended when the search's deadline passes. "" whenever there is no
 * text: a scan, a locked file, one that is broken or too slow. */
import { Worker } from "node:worker_threads";

export const PDF_BYTES = 12_000_000; // how much of a file is downloaded; a report is 0.5 to 10 MB
const AT_ONCE = 2;
const READ_MS = 3_000;
let running = 0;
const waiting = [];

export function isPdf(bytes) {
  return Boolean(bytes?.length) && Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 1024)).includes("%PDF-");
}

export async function readPdf(bytes, { signal = null, timeoutMs = READ_MS } = {}) {
  if (!isPdf(bytes) || signal?.aborted) return "";
  if (running >= AT_ONCE) {
    await new Promise((go) => {
      waiting.push(go);
      signal?.addEventListener("abort", () => { const i = waiting.indexOf(go); if (i >= 0) { waiting.splice(i, 1); go(); } }, { once: true });
    });
    if (signal?.aborted) { if (running < AT_ONCE) waiting.shift()?.(); return ""; }
  }
  running++;
  try {
    return await new Promise((resolve) => {
      const worker = new Worker(new URL("./pdfWorker.js", import.meta.url), { workerData: { bytes }, resourceLimits: { maxOldGenerationSizeMb: 256 }, stdout: true, stderr: true });
      const end = (text) => { clearTimeout(timer); signal?.removeEventListener("abort", stop); worker.terminate().catch(() => {}); resolve(typeof text === "string" ? text : ""); };
      const stop = () => end("");
      const timer = setTimeout(stop, timeoutMs);
      signal?.addEventListener("abort", stop, { once: true });
      worker.once("message", end);
      worker.once("error", stop); // out of memory included
      worker.once("exit", stop);
    });
  } finally {
    running--;
    waiting.shift()?.();
  }
}
