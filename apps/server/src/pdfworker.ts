// One PDF job in its own thread (see files.ts). It is given the function's name and its arguments and answers with the result.
import { parentPort, workerData } from "node:worker_threads";
import * as work from "./pdfwork.ts";

const { fn, args } = workerData as { fn: "pdfText" | "pdfPages" | "pdfCut" | "pdfCount" | "pdfPage"; args: unknown[] };
const fix = (v: unknown): unknown => (v instanceof Uint8Array && !Buffer.isBuffer(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : Array.isArray(v) ? v.map(fix) : v);
parentPort!.postMessage(await (work[fn] as (...a: unknown[]) => Promise<unknown>)(...(args.map(fix))));
