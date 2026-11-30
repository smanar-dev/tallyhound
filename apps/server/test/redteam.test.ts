// Red team, audit and review fixes (November 2026). Each test closes one way in that was shown to work. Every client, file and address
// here is synthetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { build } from "./harness.ts";
import { createEngine, type Engine } from "../src/kit.ts";
import { xlsxToCsv } from "../src/xlsx.ts";
/* eslint-disable @typescript-eslint/no-explicit-any */

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]);
async function firm() {
  const H = await build("memory", { letters: true }), { firmId, ownerId } = await H.newFirm(), owner = await H.signInAs("pat1@firm1.test");
  const act = async (fn: string, ...args: unknown[]) => { const r = await owner.post("/api/act", { fn, args }); assert.equal(r.status, 200, fn + ": " + r.raw.body); return r.json.result; };
  const state = async (): Promise<Engine> => { const T = createEngine(); T.load((await H.store.readState(firmId))!); return T; };
  await H.app.staff(firmId, ownerId, (T: Engine) => { T.S.firm.hound.mode = "autopilot"; T.S.firm.confirmAll = false;
    T.importRows(T.parseCSV("First,Last,Email\nMaria,Garcia,maria@x.example")); const e = T.S.engs[0]; T.itemsOf(e.id).find((i: any) => i.form === "W2").payer = "Acme Logistics"; e.confirmed = true; T.start(e.id); });
  await H.worker.pass();
  return { H, firmId, ownerId, owner, act, state };
}
const upload = (H: any, url: string, files: [string, string, Buffer][]) => { const b = "----th" + Math.random().toString(36).slice(2), parts = files.map(([name, type, bytes]) => Buffer.concat([Buffer.from("--" + b + '\r\nContent-Disposition: form-data; name="file"; filename="' + name + '"\r\nContent-Type: ' + type + "\r\n\r\n"), bytes, Buffer.from("\r\n")]));
  return H.server.inject({ method: "POST", url, payload: Buffer.concat([...parts, Buffer.from("--" + b + "--\r\n")]), headers: { "content-type": "multipart/form-data; boundary=" + b } }); };

test("red team H1: the follow-up plan never carries a client's upload key, even for a read-only user", async () => {
  const x = await firm(), T = await x.state(), e = T.S.engs[0], key = T.engOf(e.clientId).link.key;
  await x.owner.post("/api/users", { name: "Sam Reader", email: "sam@firm1.test", role: "read_only" }); const reader = await x.H.signInAs("sam@firm1.test");
  for (const who of [x.owner, reader]) { const r = await who.get("/api/clients/" + e.id + "/plan"); assert.equal(r.status, 200); assert.ok(!r.raw.body.includes(key), "the plan carried the upload key"); assert.ok(!/\/u\/[a-z]+-[a-z]{28}/.test(r.raw.body)); }
  await x.H.close();
});

test("red team L1: /api/state carries no mail-layer letter ids and no layer event ids", async () => {
  const x = await firm();
  await x.H.app.staff(x.firmId, x.ownerId, (T: Engine) => { const m = T.S.msgs.find((q: any) => q.dir === "out"); m.providerId = "lt-SECRET-1"; T.S.firm.seenIn = { "evt-SECRET-2": 1 }; });
  const body = (await x.owner.get("/api/state")).raw.body; assert.ok(!body.includes("lt-SECRET-1") && !body.includes("evt-SECRET-2"), "a layer id reached the browser"); assert.ok(!/"providerId"|"seenIn"/.test(body));
  await x.H.close();
});

test("red team H4: a tiny spreadsheet cannot stall the server: huge column letters are ignored and a zip bomb is refused in words", async () => {
  const book = (sheet: Uint8Array) => zipSync({ "xl/workbook.xml": strToU8("<workbook/>"), "xl/worksheets/sheet1.xml": sheet }, { level: 9 });
  for (const ref of ["ZZZZZ", "ZZZZZZZ", "ZZZZZZZZZZZZZZ"]) { const t = Date.now(), r = xlsxToCsv(book(strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="' + ref + '1" t="inlineStr"><is><t>x</t></is></c></row></sheetData></worksheet>')));
    assert.ok(Date.now() - t < 1000, ref + " took too long"); assert.equal(r.csv, "Name"); }
  const rows = Array.from({ length: 50 }, (_, i) => '<row r="' + (i + 1) + '"><c r="ZZZZZ' + (i + 1) + '" t="inlineStr"><is><t>x</t></is></c></row>').join(""), t = Date.now();
  xlsxToCsv(book(strToU8("<worksheet><sheetData>" + rows + "</sheetData></worksheet>"))); assert.ok(Date.now() - t < 1000);
  const bomb = book(new Uint8Array(60 * 1024 * 1024).fill(32)); assert.ok(bomb.length < 1024 * 1024); assert.match(String(xlsxToCsv(bomb).error), /unpacks to far more than a client list/);
  for (const junk of [new Uint8Array(0), strToU8("PK\u0003\u0004 broken"), zipSync({ "xl/worksheets/sheet1.xml": strToU8("<row") })]) assert.doesNotThrow(() => xlsxToCsv(junk));
});

test("review: an upload is known by its bytes: a JPEG or PDF sent as application/octet-stream is taken; a text file is refused at once in words", async () => {
  const x = await firm(), T = await x.state(), u = "/u/" + T.S.firm.slug + "-" + T.engOf(T.S.clients[0].id).link.key;
  const jp = await upload(x.H, u, [["IMG_0001.HEIC", "application/octet-stream", JPEG]]); assert.equal(jp.statusCode, 303, "an octet-stream photo was refused");
  const pdf = await upload(x.H, u, [["scan", "application/octet-stream", Buffer.from("%PDF-1.4\n%fake\n" + "x".repeat(200))]]); assert.equal(pdf.statusCode, 303, "an octet-stream PDF was refused");
  const txt = await upload(x.H, u, [["notes.txt", "application/octet-stream", Buffer.from("hello there, this is not a document at all")]]); assert.equal(txt.statusCode, 415);
  await x.H.close();
});

test("red team M2: an Authentication-Results header the sender wrote is not believed; only our own receiving server's counts", async () => {
  const x = await firm(), mail = (id: string, hdr: string) => x.H.postmarkPost("/hooks/postmark/inbound", { MessageID: id, OriginalRecipient: "test1@docs.tallyhound.test", From: "Maria Garcia <maria@x.example>", Subject: "Re: documents", TextBody: "Please stop emailing me.", Headers: [{ Name: "Authentication-Results", Value: hdr }], Attachments: [] });
  await mail("forged", "attacker.example; dmarc=pass"); await x.H.inbox.drain(); await x.H.worker.pass();
  let T = await x.state(); assert.notEqual(T.S.clients[0].emailOff, true, "a forged header stopped Maria's letters");
  await mail("real", "mx; dmarc=pass"); await x.H.inbox.drain(); await x.H.worker.pass(); T = await x.state(); assert.equal(T.S.clients[0].emailOff, true);
  await x.H.close();
});

test("red team L2: only the trusted proxy hop sets the client address, so rotating X-Forwarded-For does not get round a brake", async () => {
  const x = await firm(); let refused = 0;
  for (let i = 0; i < 80; i++) { const r = await x.H.server.inject({ method: "POST", url: "/auth/link", payload: { email: "pat1@firm1.test" }, headers: { "x-tallyhound": "1", "content-type": "application/json", "x-forwarded-for": "198.51.100." + i + ", 203.0.113.7" } }); if (r.statusCode === 429) refused++; }
  assert.ok(refused > 0, "rotating the forged part of X-Forwarded-For dodged the brake");
  await x.H.close();
});

test("red team L3: a name cannot carry line breaks into a letter's subject; notes, payers, contact names and preparer notes are scrubbed", async () => {
  const x = await firm(), T0 = await x.state(), c0 = T0.S.clients[0], e0 = T0.S.engs[0];
  // A name carrying an address or a link is refused outright; a name with only a line break is folded onto one line.
  assert.match(String(await x.act("saveClient", c0.id, { first: "Maria\r\nBcc: attacker@evil.example", last: "Garcia", email: "maria@x.example", notes: "", mobile: "" })), /A name only/);
  assert.equal(await x.act("saveClient", c0.id, { first: "Maria\r\nBcc: Someone", last: "Garcia", email: "maria@x.example", notes: "SSN 219-09-9998 and her number 219099999", mobile: "" }), null);
  let T = await x.state(); const c = T.client(c0.id); assert.ok(!/[\r\n]/.test(c.first), "a line break was kept in a name"); assert.ok(!/219-09-9998|219099999/.test(c.notes), "an SSN was kept in notes");
  assert.match(String(await x.act("addItem", e0.id, "1098", "Hillcrest Mortgage loan 99887766", "")), /no numbers/);
  await x.act("addItem", e0.id, "1098", "Hillcrest\r\nMortgage", ""); await x.act("noteForPreparer", e0.id, "Client SSN is 219-09-9998"); await x.act("addContact2", c0.id, "Luis\nGarcia", "luis@x.example");
  T = await x.state(); const js = JSON.stringify(T.S);
  assert.ok(T.S.items.some((i: any) => i.payer === "Hillcrest Mortgage")); assert.ok(!js.includes("219-09-9998")); assert.equal(T.client(c0.id).contacts[0].name, "Luis Garcia");
  await x.H.close();
});

test("review: every standard wording still saves, and wording that links elsewhere or asks for an SSN, a password or a payment is refused", async () => {
  const x = await firm(), T = await x.state();
  for (const [code, text] of Object.entries(T.TPL.en as Record<string, string>)) { const r = await x.owner.post("/api/act", { fn: "saveWording", args: [code, text.replace(/¶/g, "\n")] }); const res = r.json && r.json.result;
    assert.ok(!res || !/never asks|only link/.test(String(res)), code + " was refused by the new check: " + res); }
  // Added to a standard wording, so only the new sentence can be what is refused.
  const base = String(T.TPL.en.M35R);
  for (const bad of ["Please send us your SSN so we can finish.", "Reply with the password to your bank.", "Pay the fee online today.", "Visit http://evil.example/login now."]) {
    const r = await x.owner.post("/api/act", { fn: "saveWording", args: ["M35R", base + " " + bad] }); assert.match(String(r.json.result), /never asks|only link/, "this was allowed: " + bad); }
  for (const ok of ["Please send your pay stubs too.", "The statement your bank mailed you works.", "Send a copy without the password."]) {
    const r = await x.owner.post("/api/act", { fn: "saveWording", args: ["M35R", base + " " + ok] }); assert.ok(!/never asks|only link/.test(String(r.json.result)), "this was refused: " + ok + " -> " + r.json.result); }
  await x.H.close();
});

test("audit: a queued email or text event is scrubbed before it is sealed; ids, links and files are left alone", async () => {
  const { scrubEvent } = await import("../src/queue.ts");
  const ev = Buffer.from(JSON.stringify({ MessageID: "a123456789b", From: "maria@x.example", TextBody: "My SSN is 123-45-6789, born 03/14/1961", MediaUrl0: "https://api.example/ME123456789abc", Attachments: [{ Name: "w2.jpg", Content: "MTIzNDU2Nzg5" }] }));
  const out = JSON.parse(scrubEvent("email", ev).toString("utf8"));
  assert.equal(out.TextBody, "My SSN is [SSN removed], born [date of birth removed]"); assert.equal(out.MessageID, "a123456789b"); assert.equal(out.MediaUrl0, "https://api.example/ME123456789abc"); assert.equal(out.Attachments[0].Content, "MTIzNDU2Nzg5");
  assert.equal(scrubEvent("upload", ev).toString("utf8"), ev.toString("utf8"));
});

test("a prior-year PDF is read off the main thread: a normal file reads, and a reader that never finishes is cut off as unreadable", async () => {
  const { readPdfSafe } = await import("../src/readsafe.ts"), { pdfPagesWith } = await import("./harness.ts");
  const ok = await readPdfSafe(new Uint8Array(pdfPagesWith([["2025 Tax Organizer", "Prior Year Summary for Maria Garcia", "W-2 Midtown Transit 52,310.00"]])));
  assert.equal(ok.status, "read"); assert.ok(ok.findings.some((f: any) => f.kind === "payer" && f.payer === "Midtown Transit")); assert.ok(!JSON.stringify(ok).includes("52,310"));
  const hang = new URL("data:text/javascript,setInterval(()=>{},1000)"), t0 = Date.now(), r = await readPdfSafe(new Uint8Array([1, 2, 3]), { ms: 300, worker: hang });
  assert.equal(r.status, "unreadable"); assert.ok(Date.now() - t0 < 5000);
  assert.equal((await readPdfSafe(new Uint8Array([37, 80, 68, 70, 45, 0, 0, 0]))).status, "unreadable");
});

test("a client's PDF is opened in a worker: it still reads, cuts and counts, and a job that never finishes gets the answer an unopenable file gets", async () => {
  const F = await import("../src/files.ts"), { pdfPagesWith } = await import("./harness.ts");
  const two = pdfPagesWith([["Form W-2 Wage and Tax Statement 2026"], ["Form 1099-INT Interest Income 2026"]]);
  assert.match(await F.pdfText(two), /W-2/); assert.equal(await F.pdfCount(two), 2); const pages = await F.pdfPages(two); assert.equal(pages!.length, 2); assert.ok(Buffer.isBuffer(pages![0]) && pages![0]!.length > 1000);
  assert.equal(await F.pdfCut(two, [1, 2], []), two, "every page: the caller's own bytes come back"); const one = await F.pdfCut(two, [1], [[2]]); assert.ok(one && one !== two && (await F.pdfCount(one)) === 1);
  assert.equal(await F.pdfText(Buffer.from("not a pdf")), ""); assert.equal(await F.pdfPages(Buffer.from("not a pdf")), null);
  const hang = new URL("data:text/javascript,setInterval(()=>{},1000)"), t0 = Date.now();
  assert.equal(await F.inWorker("pdfText", [two], "", { ms: 300, worker: hang }), ""); assert.ok(Date.now() - t0 < 5000);
});
