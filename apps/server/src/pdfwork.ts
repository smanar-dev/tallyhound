// Opening a PDF: the text it carries, a picture of each page, one form cut out of a longer file, a page count.
// These run a PDF library on a file from outside (a client's upload, an email from anyone), so they only ever run inside a worker
// thread (pdfworker.ts, started by files.ts) with a time limit and a memory limit. Nothing else imports this file.
import sharp from "sharp";
import { kitPagesToFile } from "./kit.ts";

export const PDF_TEXT_PAGES = 5, PDF_TEXT_MAX = 20000, PDF_PAGE_WIDTH = 1500, PDF_MAX_PAGES = 90;   // the pipeline reads at most 90 pages of one file

/** The text a PDF carries, first pages only. Empty for a scan, a locked file or anything that will not parse: those go to the model as they are. */
export async function pdfText(bytes: Buffer): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const doc = await getDocumentProxy(new Uint8Array(bytes)), n = Math.min(doc.numPages, PDF_TEXT_PAGES), parts: string[] = [];
    const all = await extractText(doc, { mergePages: false });
    for (let i = 0; i < n; i++) parts.push(String(all.text[i] || ""));
    return parts.join("\n").replace(/[ \t]+/g, " ").trim().slice(0, PDF_TEXT_MAX);
  } catch { return ""; }
}

/** One picture per page of a PDF with more than one page (T-143), so several forms saved as one file can be told apart and split.
 *  Null for a single page, a locked file or anything that will not draw: those go to the model whole. Pages past the limit are
 *  counted, not drawn, so the pipeline can say how many were left unread. */
export async function pdfPages(bytes: Buffer): Promise<Buffer[] | null> {
  try {
    const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
    const doc = await getDocumentProxy(new Uint8Array(bytes)), total = doc.numPages; if (total < 2) return null;
    const out: Buffer[] = [];
    for (let i = 1; i <= Math.min(total, PDF_MAX_PAGES); i++) {
      const png = await renderPageAsImage(doc, i, { canvasImport: () => import("@napi-rs/canvas"), width: PDF_PAGE_WIDTH });
      out.push(await sharp(Buffer.from(png)).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer());
    }
    for (let i = out.length; i < total && i < PDF_MAX_PAGES * 10; i++) out.push(Buffer.alloc(0));
    return out;
  } catch { return null; }
}

/** One form's own PDF out of a file that held several (TH-DOC-19): the pages `pagesToFile` gives it, copied unchanged into a new
 *  file. Returns the same bytes when the document has every page, and null when the file cannot be opened or cut (the caller then
 *  keeps the whole file). The original is never changed. */
export async function pdfCut(bytes: Buffer, own: number[], others: number[][]): Promise<Buffer | null> {
  try {
    const { PDFDocument } = await import("pdf-lib"), src = await PDFDocument.load(new Uint8Array(bytes), { updateMetadata: false }), total = src.getPageCount();
    const pages = kitPagesToFile(total, own, others); if (!pages.length) return null; if (pages.length === total) return "same" as unknown as Buffer;
    const out = await PDFDocument.create(); (await out.copyPages(src, pages.map((n) => n - 1))).forEach((p) => out.addPage(p));
    return Buffer.from(await out.save());
  } catch { return null; }
}

/** How many pages a PDF has. 0 for anything that is not a PDF we can open. */
export async function pdfCount(bytes: Buffer): Promise<number> {
  try { const { getDocumentProxy } = await import("unpdf"); return (await getDocumentProxy(new Uint8Array(bytes))).numPages; } catch { return 0; }
}
/** One page of a PDF as a picture, for staff to look at inside the app. Null when it cannot be drawn. */
export async function pdfPage(bytes: Buffer, n: number): Promise<Buffer | null> {
  try {
    const { getDocumentProxy, renderPageAsImage } = await import("unpdf"), doc = await getDocumentProxy(new Uint8Array(bytes)); if (!Number.isInteger(n) || n < 1 || n > doc.numPages) return null;
    return await sharp(Buffer.from(await renderPageAsImage(doc, n, { canvasImport: () => import("@napi-rs/canvas"), width: PDF_PAGE_WIDTH }))).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
  } catch { return null; }
}

