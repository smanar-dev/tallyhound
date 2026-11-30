// A prior-year PDF is a file from outside, read by a PDF library. It is read in a worker thread with a time limit and a memory limit,
// so a file built to hang or to swallow memory costs one worker and an "unreadable" answer, never the service (red team: untested PDFs).
// The file is held in memory for the read and never stored (docs/FETCH.md).
import { Worker } from "node:worker_threads";
import type { ReadResult } from "./reader.ts";

const UNREADABLE: ReadResult = { kind: "unknown", status: "unreadable", findings: [], pages: 0 };
export const READ_MS = 20000, READ_MB = 512;

export function readPdfSafe(bytes: Uint8Array, o: { ms?: number; maxPages?: number; worker?: URL } = {}): Promise<ReadResult> {
  return new Promise((resolve) => {
    let done = false; const copy = bytes.slice().buffer;
    const w = new Worker(o.worker || new URL("./readworker.ts", import.meta.url), { workerData: { bytes: copy, maxPages: o.maxPages || 60 }, transferList: [copy], resourceLimits: { maxOldGenerationSizeMb: READ_MB } });
    const end = (r: ReadResult) => { if (done) return; done = true; clearTimeout(t); void w.terminate(); resolve(r); };
    const t = setTimeout(() => end(UNREADABLE), o.ms || READ_MS);
    w.once("message", (r: ReadResult) => end(r && typeof r === "object" && Array.isArray(r.findings) ? r : UNREADABLE));
    w.once("error", () => end(UNREADABLE)); w.once("exit", () => end(UNREADABLE));
  });
}
