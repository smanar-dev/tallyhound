// Getting a file ready before anything reads it (T-127, T-137): the tools packages/adapters/prepare.js asks for.
//   heic   iPhone photos become JPEG
//   image  turned upright, shrunk to 2,000 px on the long side, brightness measured
//   scan   a ClamAV daemon, when one is configured
// and the text inside a PDF, so packages/core/precheck.js can read the form and year without the model.
import net from "node:net";
import sharp from "sharp";
import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";
import { kitPrepare, type PrepareOpts } from "./kit.ts";
const require = createRequire(import.meta.url);

export const LONG_SIDE = 2000;
export { PDF_TEXT_PAGES, PDF_TEXT_MAX, PDF_PAGE_WIDTH, PDF_MAX_PAGES } from "./pdfwork.ts";

export function prepareOpts(o: { clamav?: { host: string; port: number } } = {}): PrepareOpts {
  const heicConvert = require("heic-convert") as (a: { buffer: Buffer; format: "JPEG"; quality: number }) => Promise<ArrayBuffer>;
  const opt: PrepareOpts = {
    async heic(bytes) { return Buffer.from(await heicConvert({ buffer: bytes, format: "JPEG", quality: 0.92 })); },
    // rotate() with no angle applies the camera's own orientation tag and then drops it, so the page is upright for the model and for staff.
    // No sharpness number is returned: the kit's threshold for it is a guess until it is tuned on real photos (T-44, T-89).
    async image(bytes) {
      const out = await sharp(bytes, { failOn: "error" }).rotate().resize(LONG_SIDE, LONG_SIDE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
      const st = await sharp(out.data).greyscale().stats();
      return { bytes: out.data, width: out.info.width, height: out.info.height, mean: Math.round(st.channels[0]!.mean) };
    }
  };
  if (o.clamav) { const { clamav } = require("../../../packages/adapters/prepare.js") as { clamav(a: { connect(): net.Socket }): (b: Buffer) => Promise<{ clean: boolean; name?: string }> }; opt.scan = clamav({ connect: () => net.connect(o.clamav!.port, o.clamav!.host) }); }
  return opt;
}

// A PDF is a file from outside (a client's upload, an email from anyone) opened by a PDF library. Every such job runs in its own worker
// thread with a time limit and a memory limit, so a file built to hang the library or swallow memory costs one worker and the answer a
// file that will not open already gets ("" / null / 0), never the service. The work itself is in pdfwork.ts.
export const PDF_MS = 60000, PDF_MB = 1024;
const buf = (v: unknown): unknown => (v instanceof Uint8Array && !Buffer.isBuffer(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : Array.isArray(v) ? v.map(buf) : v);
export function inWorker<T>(fn: string, args: unknown[], fallback: T, o: { ms?: number; worker?: URL } = {}): Promise<T> {
  return new Promise((resolve) => {
    let done = false; const w = new Worker(o.worker || new URL("./pdfworker.ts", import.meta.url), { workerData: { fn, args }, resourceLimits: { maxOldGenerationSizeMb: PDF_MB } });
    const end = (r: T) => { if (done) return; done = true; clearTimeout(t); void w.terminate(); resolve(r); };
    const t = setTimeout(() => end(fallback), o.ms || PDF_MS);
    w.once("message", (r: unknown) => end(buf(r) as T)); w.once("error", () => end(fallback)); w.once("exit", () => end(fallback));
  });
}
/** The text a PDF carries, first pages only. Empty for a scan, a locked file or anything that will not parse: those go to the model as they are. */
export const pdfText = (bytes: Buffer): Promise<string> => inWorker("pdfText", [bytes], "");
/** One picture per page of a PDF with more than one page (T-143). Null for a single page, a locked file or anything that will not draw. */
export const pdfPages = (bytes: Buffer): Promise<Buffer[] | null> => inWorker<Buffer[] | null>("pdfPages", [bytes], null, { ms: PDF_MS * 3 });
/** One form's own PDF out of a file that held several (TH-DOC-19). The same bytes when the document has every page; null when the file cannot be cut. */
export const pdfCut = async (bytes: Buffer, own: number[], others: number[][]): Promise<Buffer | null> => { const r = await inWorker<Buffer | string | null>("pdfCut", [bytes, own, others], null); return r === "same" ? bytes : (r as Buffer | null); };
/** How many pages a PDF has. 0 for anything that is not a PDF we can open. */
export const pdfCount = (bytes: Buffer): Promise<number> => inWorker("pdfCount", [bytes], 0);
/** One page of a PDF as a picture, for staff to look at inside the app. Null when it cannot be drawn. */
export const pdfPage = (bytes: Buffer, n: number): Promise<Buffer | null> => inWorker<Buffer | null>("pdfPage", [bytes, n], null);

export interface InFile { pages?: Buffer[]; bytes: Buffer; contentType?: string; name?: string; inline?: boolean; width?: number; height?: number; locked?: boolean; text?: string; refused?: string }
/** One arriving file, made ready for the pipeline. Used for texts, email, and staff uploads alike. */
export async function ready(file: InFile, opt: PrepareOpts): Promise<InFile> {
  if (!file.bytes.length) return file;   // the email adapter's marker for a file over the size limit
  let p;
  try { p = await kitPrepare.prepare(file, opt); }
  catch { p = { bytes: file.bytes, refused: "damaged", name: file.name, inline: file.inline }; }   // a file that says it is a photo and is not one
  // A file we cannot open or the scanner refused: the client is asked for a photo or PDF instead.
  if (p.refused) return { bytes: p.bytes as Buffer, contentType: "application/x-unreadable", name: p.name as string | undefined, inline: !!p.inline, refused: String(p.refused) };
  const pdf = p.contentType === "application/pdf" && !p.locked, text = pdf ? await pdfText(p.bytes) : "", pages = pdf ? await pdfPages(p.bytes) : null;
  return { bytes: p.bytes as Buffer, contentType: p.contentType as string, name: p.name as string | undefined, inline: !!p.inline, width: (p.width ?? file.width) as number | undefined, height: (p.height ?? file.height) as number | undefined, locked: !!p.locked, text: text || undefined, pages: pages || undefined };
}
