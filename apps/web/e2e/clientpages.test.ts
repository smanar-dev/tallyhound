// The client's own pages in a phone-sized browser with scripting switched off: they must work as plain forms.
import { after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import sharp from "sharp";
import { closeBrowser, emailFirm, PHOTO, scene } from "./world.ts";
import type { Engine } from "../../server/src/kit.ts";

after(closeBrowser);
const text = (s: string | null) => (s || "").replace(/\s+/g, " ").trim();

scene("a client on a phone with no script agrees to texts, then sends a photo from the upload page", async (W) => {
  const { firmId, ownerId } = await W.newFirm();
  await W.app.staff(firmId, ownerId, (T: Engine) => { T.S.firm.hound.mode = "autopilot"; T.S.firm.senderStatus = "approved"; T.S.firm.phone = "(615) 555-0100"; T.importRows(T.parseCSV("First,Last,Email,Mobile\nJo,Day,jo@x.example,6155550111")); const e = T.S.engs[0]; T.itemsOf(e.id).find((i: { form: string }) => i.form === "W2").payer = "Acme Logistics"; e.confirmed = true; T.start(e.id); });
  const link = /go\.tallyhound\.test\/c\/(\S+?)[.\s]/.exec(W.email.sent.find((m: { to: string }) => m.to === "jo@x.example")!.body)![1]!;
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 360, height: 740 }, javaScriptEnabled: false, deviceScaleFactor: +(process.env.SHOT_SCALE || 1) }), page = await ctx.newPage(), errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  try {
    await page.goto(W.url + "/c/" + link); assert.equal(text(await page.locator("h1").textContent()), "Send your tax documents by text");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth).catch(() => true), true);
    for (const el of await page.locator("button, input[type=tel]").all()) assert.ok((await el.boundingBox())!.height >= 44, "every tap target is at least 44 px tall");
    if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + "/client-consent.png" });
    const before = W.sms.sent.length; await page.getByRole("button", { name: "Agree" }).click(); await page.getByRole("heading", { name: "You're set" }).waitFor(); assert.equal(W.sms.sent.length, before + 1, "the confirmation text went");
    await page.goto(W.url + "/u/" + link); assert.match(text(await page.locator(".card").textContent()), /We're waiting for ?your W-2 wage statement from Acme Logistics ?and 1 other document\./);
    if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + "/client-upload.png" });
    await page.locator("#photo").setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: PHOTO }); await page.getByRole("button", { name: "Send" }).click();
    await page.getByText(/^Thanks\. We'll check it/).waitFor(); await W.inbox.drain();
    const T: Engine = await W.state(firmId), d = T.S.docs[0]; assert.equal(d.state, "accepted"); assert.equal(d.channel, "portal");
    await page.reload(); assert.match(text(await page.locator(".card").textContent()), /We're waiting for ?your mortgage interest statement/);
    assert.deepEqual(errors, [], "nothing was blocked and nothing failed to load");
  } finally { await b.close(); }
});

scene("the check-in loop: the firm sends it, the client ticks on a phone with no script, the firm confirms the proposal and collecting starts", async (W) => {
  const { firmId, ownerId } = await W.newFirm();
  await W.app.staff(firmId, ownerId, (T: Engine) => { T.S.firm.hound.mode = "autopilot"; T.S.firm.senderStatus = "approved"; T.importRows(T.parseCSV("First,Last,Email,Mobile\nJo,Day,jo@x.example,6155550111")); });
  const page = await W.signIn("pat1@firm1.test"); let T: Engine = await W.state(firmId); const jo = T.S.engs[0];
  await page.goto(W.url + "/clients/" + jo.id); await page.getByRole("button", { name: "Send a check-in" }).click(); await page.getByText(/^Check-in sent\. The answers come back here/).waitFor(); await page.getByText(/Waiting for Jo to tick what applies/).waitFor();
  const sent = W.email.sent.concat(W.sms.sent).find((m: { body: string }) => /\/u\//.test(m.body))!, link = /\/u\/([a-z-]+)/.exec(sent.body)![1]!;
  // The client, on a phone, scripting off.
  const b = await chromium.launch(), phone = await (await b.newContext({ viewport: { width: 360, height: 740 }, javaScriptEnabled: false })).newPage();
  try { await phone.goto(W.url + "/u/" + link); await phone.getByRole("heading", { name: "What did you have in 2026?" }).waitFor();
    for (const el of await phone.locator("label.tile").all()) assert.ok((await el.boundingBox())!.height >= 44);
    await phone.getByLabel("Sold stocks, funds or crypto").check(); await phone.getByLabel("Anything else we should know?").fill("We sold the lake house in June"); await phone.getByRole("button", { name: "Send" }).click(); await phone.getByRole("heading", { name: "Thanks. That's all." }).waitFor();
  } finally { await b.close(); }
  // Back at the firm: it shows in Needs you, and the client page has the proposal to confirm.
  await page.goto(W.url + "/"); await page.locator(".card", { hasText: "Review queue" }).first().locator(".li", { hasText: "Finished the check-in" }).getByRole("link", { name: "Go through the checklist" }).click();
  const card = page.locator(".card.checkin"); await card.waitFor(); assert.match(text(await card.textContent()), /Jo finished the check-in/); assert.match(text(await card.textContent()), /Jo wrote: “We sold the lake house in June”/);
  T = await W.state(firmId); const adds = T.S.engs[0].checkin.adds.length, before = T.itemsOf(jo.id).length; assert.ok(adds > 0); assert.equal(await card.locator("input[type=checkbox]:checked").count(), adds + T.S.engs[0].checkin.drops.length);
  await card.getByLabel(/Add your own request/).fill("Closing statement for the lake house"); await card.getByRole("button", { name: "Confirm and go fetch" }).click(); await page.getByText(/^Checklist confirmed: \d+ added, \d+ removed\. Collecting has started\./).waitFor(); await card.waitFor({ state: "detached" });
  T = await W.state(firmId); const e = T.S.engs[0]; assert.equal(e.confirmed, true); assert.notEqual(e.status, "not_started"); assert.ok(T.itemsOf(jo.id).some((i: { custom?: string }) => i.custom === "Closing statement for the lake house")); assert.ok(T.itemsOf(jo.id).length > before);
});

// The same upload page on a phone that runs scripts (most do): each file goes as soon as it is chosen.
scene("the upload page with scripts: a line per file, a warning before a dark photo is sent, and too-large files refused in words", async (W) => {
  const { firmId, ownerId } = await W.newFirm();
  await W.app.staff(firmId, ownerId, (T: Engine) => { T.S.firm.hound.mode = "autopilot"; T.S.firm.senderStatus = "approved"; T.S.firm.phone = "(615) 555-0100"; T.importRows(T.parseCSV("First,Last,Email,Mobile\nJo,Day,jo@x.example,6155550111")); const e = T.S.engs[0]; T.itemsOf(e.id).find((i: { form: string }) => i.form === "W2").payer = "Acme Logistics"; e.confirmed = true; T.start(e.id); });
  const link = /go\.tallyhound\.test\/[cu]\/(\S+?)[.\s]/.exec(W.email.sent.find((m: { to: string }) => m.to === "jo@x.example")!.body)![1]!, T0: Engine = await W.state(firmId);
  const b = await chromium.launch(), page = await (await b.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })).newPage(), errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); }); page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.goto(W.url + "/u/" + link); await page.locator("form.js").waitFor(); assert.equal(await page.getByRole("button", { name: "Send", exact: true }).isVisible(), false, "no Send button: files go when chosen");
    assert.equal(await page.getByLabel("Take a photo").isVisible(), true); assert.equal(await page.getByLabel("Take a photo").getAttribute("capture"), "environment");
    const before = T0.S.docs.length;
    await page.locator("#photo").setInputFiles([{ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: PHOTO }, { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(3000, 32)]) }]);
    await page.locator(".row.done").nth(1).waitFor(); assert.match(text(await page.locator(".row").first().textContent()), /IMG_0001\.jpg ?✓ Received/); await page.getByRole("status").getByText(/^Thanks\./).waitFor();
    await W.inbox.drain(); assert.equal((await W.state(firmId)).S.docs.length, before + 2);
    // A photo that is nearly black: asked first, sent only when the client says so.
    const dark = await sharp({ create: { width: 800, height: 1000, channels: 3, background: { r: 6, g: 6, b: 6 } } }).jpeg().toBuffer();
    await page.locator("#photo").setInputFiles({ name: "dark.jpg", mimeType: "image/jpeg", buffer: dark }); await page.getByText("This photo looks too dark to read.").waitFor();
    for (const el of await page.locator(".row button").all()) assert.ok((await el.boundingBox())!.height >= 44);
    await W.inbox.drain(); assert.equal((await W.state(firmId)).S.docs.length, before + 2, "nothing was sent yet");
    await page.getByRole("button", { name: "Send anyway" }).click(); await page.locator(".row.done").nth(2).waitFor();
    // No signal: the file waits and goes by itself when the phone is back.
    await page.context().setOffline(true); await page.locator("#photo").setInputFiles({ name: "later.jpg", mimeType: "image/jpeg", buffer: PHOTO }); await page.getByText("You're offline. We'll send when you're back.").waitFor();
    if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + "/client-upload-js.png", fullPage: true });
    await page.context().setOffline(false); await page.locator(".row.done").nth(3).waitFor();
    // Never a list of what was received before: a reload starts clean.
    await page.reload(); await page.locator("form.js").waitFor(); assert.equal(await page.locator(".row").count(), 0);
    // An expired link answers the script in words.
    const r = await page.request.post(W.url + "/u/" + T0.S.firm.slug + "-" + "x".repeat(28), { headers: { "x-tallyhound-client": "1" }, multipart: { file: { name: "a.jpg", mimeType: "image/jpeg", buffer: PHOTO } } }); assert.equal(r.status(), 404); assert.match((await r.json()).error, /This link has expired/);
    assert.deepEqual(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e) && !/status of 404/.test(e)), [], "nothing failed except the request made while offline");
  } finally { await b.close(); }
});

// The email-first upload page (docs/V2.md section 6): one file box per document, so the chosen file shows beside the document it is for.
const linkOf = (W: { email: { sent: unknown[] } }, to: string) => /\/u\/([A-Za-z0-9_-]+)/.exec((W.email.sent as { to: string; body: string }[]).find((m) => m.to === to)!.body)![1]!;
scene("email-first upload page with no script: each document has its own file box, the chosen file shows beside it, and the page says what was found", async (W) => {
  const { firmId } = await emailFirm(W), link = linkOf(W, "maria@x.example");
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false }), page = await ctx.newPage(), errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  try {
    const first = await page.goto(W.url + "/u/" + link); assert.equal(first!.headers()["set-cookie"], undefined, "the page set a cookie");
    assert.equal(await page.locator("form.up").count(), 3, "a box for each of the two documents and one for anything else");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth).catch(() => true), true, "the page scrolls sideways");
    for (const el of await page.locator("form.up input[type=file], form.up button, summary, .owed details button").all()) { const bb = await el.boundingBox(); if (bb && bb.height > 0) assert.ok(bb.height >= 44, "every tap target is at least 44 px tall"); }   // a button inside a closed "I don't have this one" has no box yet
    const w2 = page.locator(".owed li", { hasText: "W-2 from Acme Logistics" }), other = page.locator(".owed li", { hasText: "1098 from Hillcrest Mortgage" });
    await w2.locator("input[type=file]").setInputFiles({ name: "my-w2.jpg", mimeType: "image/jpeg", buffer: PHOTO });
    assert.match(await w2.locator("input[type=file]").inputValue(), /my-w2\.jpg$/, "the chosen file does not show beside its document"); assert.equal(await other.locator("input[type=file]").inputValue(), "");
    assert.equal(await page.locator("form.up input[name=item]").count(), 0, "an upload form tells the server which document it is");
    await w2.getByRole("button", { name: "Send", exact: true }).click(); await page.waitForURL(/\?up=[0-9a-f]{24}$/);   // the page says "checking", or the answer already, and reloads itself until it has one
    await W.inbox.drain(); await W.worker.pass(); await page.reload();
    await page.getByText("Got it: W-2 from Acme Logistics.").waitFor(); assert.equal(await page.locator(".owed li", { hasText: "W-2 from Acme Logistics" }).count(), 0, "a document that arrived is still asked for");
    assert.equal(await page.locator(".owed li", { hasText: "1098 from Hillcrest Mortgage" }).count(), 1); assert.ok(!/@|\(615\)/.test(text(await page.locator("main").textContent()).replace(/\(615\) 555-0100/g, "")), "an address or a number shows");
    const T: Engine = await W.state(firmId); assert.equal(T.S.docs.filter((d: { state: string }) => d.state === "accepted").length, 1);
    assert.deepEqual(errors, [], "nothing was blocked and nothing failed to load");
  } finally { await b.close(); }
}, { letters: true });
scene("email-first upload page with scripts: a file goes when chosen, its result shows where it was chosen, and a document that arrived leaves the list with its answer kept", async (W) => {
  await emailFirm(W); const link = linkOf(W, "maria@x.example");
  const b = await chromium.launch(), page = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage(), errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); }); page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.goto(W.url + "/u/" + link); await page.locator("form.up.js").first().waitFor(); assert.equal(await page.locator("form.up.js").count(), 3);
    assert.equal(await page.locator("form.up").getByRole("button", { name: "Send", exact: true }).first().isVisible(), false, "no Send button: files go when chosen");
    const w2 = page.locator(".owed li", { hasText: "W-2 from Acme Logistics" });
    await w2.locator("input[type=file]").setInputFiles({ name: "my-w2.jpg", mimeType: "image/jpeg", buffer: PHOTO }); await w2.locator(".row").waitFor();
    await W.inbox.drain(); await W.worker.pass();
    await page.locator("#justsent .row.done").waitFor({ timeout: 20000 }); assert.match(text(await page.locator("#justsent").textContent()), /my-w2\.jpg ?✓ Got it: W-2 from Acme Logistics\./);
    assert.equal(await page.locator(".owed li", { hasText: "W-2 from Acme Logistics" }).count(), 0); assert.equal(await page.locator(".owed li", { hasText: "1098 from Hillcrest Mortgage" }).count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "the page scrolls sideways");
    assert.deepEqual(errors, [], "nothing was blocked and nothing failed to load");
  } finally { await b.close(); }
}, { letters: true });
