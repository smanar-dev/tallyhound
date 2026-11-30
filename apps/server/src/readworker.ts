// Runs the prior-year PDF reader off the main thread (see readsafe.ts). It gets the file's bytes and answers with the findings, nothing else.
import { parentPort, workerData } from "node:worker_threads";
import { readPdf } from "./reader.ts";

const r = await readPdf(new Uint8Array(workerData.bytes as ArrayBuffer), workerData.maxPages as number);
parentPort!.postMessage(r);
