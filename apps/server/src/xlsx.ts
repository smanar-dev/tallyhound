// A spreadsheet (XLSX) client list becomes CSV text on the server (docs/FETCH.md, "Import flow", step 1). Only the first sheet, only
// cell values: no formulas are run and nothing else in the file is read. An XLSX file is a zip of XML parts; fflate opens it.
import { unzipSync, strFromU8 } from "fflate";

export const XLSX_MAX_BYTES = 10 * 1024 * 1024, XLSX_MAX_ROWS = 2001;
// Red team: a tiny file can claim a cell in column ZZZZZ, or inflate to hundreds of megabytes. A client list is never wider than a few
// dozen columns, so cells past XLSX_MAX_COLS are ignored, and the parts read may not inflate past XLSX_MAX_INFLATED in all, or by more than
// XLSX_MAX_RATIO times their packed size.
export const XLSX_MAX_COLS = 256, XLSX_MAX_INFLATED = 50 * 1024 * 1024, XLSX_MAX_RATIO = 200;
const unxml = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const col = (ref: string) => { const m = /^([A-Z]+)/.exec(ref) || ["", "A"]; let n = 0; for (const ch of m[1]!) { n = n * 26 + ch.charCodeAt(0) - 64; if (n > 16384) return 16384; } return n - 1; };
const csvCell = (v: string) => (/[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);

/** CSV text from the first sheet, or an error in words. */
export function xlsxToCsv(bytes: Uint8Array): { csv?: string; error?: string } {
  if (bytes.length > XLSX_MAX_BYTES) return { error: "That spreadsheet is over 10 MB. Save it as CSV and try again" };
  let z: Record<string, Uint8Array>, total = 0, bomb = false;
  try {
    z = unzipSync(bytes, { filter: (f) => {
      if (!/^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml|_rels\/workbook\.xml\.rels)$/.test(f.name)) return false;
      total += f.originalSize; if (total > XLSX_MAX_INFLATED || (f.size > 0 && f.originalSize / f.size > XLSX_MAX_RATIO && f.originalSize > 1024 * 1024)) { bomb = true; return false; }
      return true;
    } });
  } catch { return { error: bomb ? "That spreadsheet unpacks to far more than a client list. Save it as CSV and try again" : "That is not a spreadsheet Tallyhound can open. Save it as CSV and try again" }; }
  if (bomb) return { error: "That spreadsheet unpacks to far more than a client list. Save it as CSV and try again" };
  // The size a zip declares can be false: what actually came out is counted too.
  if (Object.values(z).reduce((n, u) => n + u.length, 0) > XLSX_MAX_INFLATED) return { error: "That spreadsheet unpacks to far more than a client list. Save it as CSV and try again" };
  const shared = z["xl/sharedStrings.xml"] ? [...strFromU8(z["xl/sharedStrings.xml"]).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml((m[1]!.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).join(""))) : [];
  const sheets = Object.keys(z).filter((k) => /worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => +/sheet(\d+)/.exec(a)![1]! - +/sheet(\d+)/.exec(b)![1]!); if (!sheets.length) return { error: "That spreadsheet has no sheet in it" };
  const rows: string[][] = [];
  for (const r of strFromU8(z[sheets[0]!]!).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= XLSX_MAX_ROWS) break; const out: string[] = [];
    for (const c of r[1]!.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]!, body = c[2] || "", ref = /r="([A-Z]+\d+)"/.exec(attrs), t = /t="(\w+)"/.exec(attrs), v = /<v>([\s\S]*?)<\/v>/.exec(body), is = /<is>([\s\S]*?)<\/is>/.exec(body);
      const val = t && t[1] === "s" && v ? shared[+v[1]!] || "" : t && t[1] === "inlineStr" && is ? unxml(is[1]!) : v ? unxml(v[1]!) : "";
      const i = ref ? col(ref[1]!) : out.length; if (i < 0 || i >= XLSX_MAX_COLS) continue; while (out.length < i) out.push(""); out[i] = val.trim();
    }
    if (out.some((x) => x)) rows.push(out);
  }
  if (!rows.length) return { error: "That spreadsheet is empty" };
  return { csv: rows.map((r) => r.map(csvCell).join(",")).join("\n") };
}
