// Accessibility, checked with a tool: axe-core runs its WCAG 2.0, 2.1 and 2.2 A and AA rules on every staff screen and every page a
// client sees, at a desk (1360 px) and on a phone (390 px). Nothing serious or critical may be found. axe only finds what a machine
// can find (contrast, names, labels, roles, landmarks, structure): it does not replace a person with a screen reader.
import { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium, type Page } from "playwright";
import { busyEmailFirm, closeBrowser, scene, type World } from "./world.ts";
import type { Engine } from "../../server/src/kit.ts";

after(closeBrowser);
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
// The list of screens lives in rules.test.ts (CLAUDE.md). It is read from the file, because importing a test file would run its tests again.
const ROUTES: string[] = JSON.parse(/export const ROUTES = (\[[^\]]*\]);/.exec(readFileSync(new URL("./rules.test.ts", import.meta.url), "utf8"))![1]!);
const SIZES = [{ width: 1360, height: 900 }, { width: 390, height: 844 }];
interface Found { where: string; rule: string; impact: string; n: number; first: string; help: string }
// The source is handed to the page through the debugger, so the app's Content-Security-Policy stays exactly as it ships.
async function scan(page: Page, where: string, out: Found[]) {
  await page.evaluate(AXE + "\n;void 0");
  const v = await page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run(c: unknown, o: unknown): Promise<{ violations: { id: string; impact: string; help: string; nodes: { target: string[]; failureSummary: string }[] }[] }> } }).axe
      .run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, resultTypes: ["violations"] });
    return r.violations.map((x) => ({ rule: x.id, impact: x.impact, help: x.help, n: x.nodes.length, first: x.nodes[0] ? x.nodes[0].target.join(" ") + " :: " + String(x.nodes[0].failureSummary || "").replace(/\s+/g, " ").slice(0, 220) : "" }));
  });
  for (const x of v) out.push({ where, ...x });
}
const serious = (L: Found[]) => L.filter((x) => x.impact === "serious" || x.impact === "critical");
const say = (L: Found[]) => "\n" + [...new Set(L.map((x) => x.rule + " (" + x.impact + "): " + x.help))].map((k) => k + "\n" + L.filter((x) => k.startsWith(x.rule + " ")).slice(0, 6).map((x) => "    " + x.where + " x" + x.n + " " + x.first).join("\n")).join("\n");
const settle = async (page: Page) => { await page.waitForLoadState("load"); await page.locator("main, .signin, body > *").first().waitFor(); await page.waitForTimeout(100); };
const TABS = ["", "?tab=documents", "?tab=conversation", "?tab=plan", "?tab=activity", "?tab=details"];
const MORE = ["/needs-you?show=document", "/needs-you?show=step", "/messages?show=unknown", "/clients?do=add", "/hound?tab=next", "/hound?tab=ask", "/hound?tab=drafts", "/hound?tab=rules",
  "/settings?tab=people", "/settings?tab=checklists", "/settings?tab=documents", "/settings?tab=wording", "/settings?tab=hours", "/settings?tab=plan", "/settings?tab=domain", "/settings?tab=files", "/settings?tab=mailbox", "/settings?tab=security", "/clients/nobody"];
const CSV = "Client ID,First name,Last name,Email,SSN,Returning\n3001,Nora,Quinn,nora@x.example,123-45-6789,yes\n3002,Omar,Reyes,omar@x.example,234-56-7890,no\n";

scene("accessibility: no serious or critical axe finding on any staff screen of an email-first firm, at a desk and on a phone", async (W: World) => {
  const { firmId } = await busyEmailFirm(W), T: Engine = await W.state(firmId), found: Found[] = [];
  const routes = [...new Set(ROUTES.concat(TABS.map((t) => "/clients/" + T.S.engs[0].id + t), ["/clients/" + T.S.engs[2].id], MORE))];
  for (const size of SIZES) {
    const page = await W.signIn("pat1@firm1.test", size), tag = size.width + "px ";
    for (const r of routes) { await page.goto(W.url + r); await settle(page); await scan(page, tag + r, found); }
    // The bell, and the three steps of bringing clients in.
    await page.goto(W.url + "/"); await settle(page); const bell = page.getByRole("button", { name: /^Barks/ }).first(); if (await bell.count()) { await bell.click(); await page.waitForTimeout(200); await scan(page, tag + "the bell, open", found); }
    if (size.width > 1000) {
      await page.goto(W.url + "/add-clients"); await page.getByRole("heading", { name: "Bring in your client list" }).waitFor(); await scan(page, tag + "import step 1", found);
      await page.locator("input[type=file]").first().setInputFiles({ name: "clients.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) }); await page.getByRole("heading", { name: "Match the columns" }).waitFor(); await scan(page, tag + "import: match the columns", found);
      await page.getByRole("button", { name: "Bring them in" }).click(); await page.getByRole("button", { name: "Next: last year's records" }).waitFor(); await scan(page, tag + "import: rows brought in", found);
      await page.getByRole("button", { name: "Next: last year's records" }).click(); await page.getByRole("heading", { name: "Add last year's records" }).waitFor(); await scan(page, tag + "import step 2", found);
      await page.getByRole("button", { name: "Skip" }).click(); await page.locator(".stat[data-n=look]").waitFor(); await scan(page, tag + "import step 3", found);
    } else {
      // On a phone: the menu open, and the import picked up where the desk left it.
      await page.goto(W.url + "/"); await settle(page); await page.getByRole("button", { name: "Menu" }).click(); await page.waitForTimeout(250); await scan(page, tag + "the menu, open", found);
      await page.goto(W.url + "/add-clients"); await settle(page); await scan(page, tag + "import, picked up again", found);
    }
  }
  const bad = serious(found); assert.equal(bad.length, 0, "axe found serious or critical problems:" + say(bad));
  if (process.env.A11Y_ALL) console.log("moderate and minor:" + say(found.filter((x) => !serious([x]).length)));
}, { letters: true });

scene("accessibility: no serious or critical axe finding on sign-in or on any page a client sees", async (W: World) => {
  const { firmId } = await busyEmailFirm(W), T: Engine = await W.state(firmId), found: Found[] = [];
  const letter = (W.email.sent as { to: string; body: string; unsubscribe?: string }[]).find((m) => m.to === "maria@x.example")!, up = "/u/" + /\/u\/([A-Za-z0-9_-]+)/.exec(letter.body)![1]!, un = "/e/" + /\/e\/([A-Za-z0-9_-]+)/.exec(String(letter.unsubscribe))![1]!;
  const b = await chromium.launch();
  try {
    for (const size of SIZES) {
      const page = await (await b.newContext({ viewport: size })).newPage(), tag = size.width + "px ";
      for (const [name, path] of [["sign-in", "/signin"], ["upload page", up], ["upload page, the answer to what was sent", up + "?up=" + "a".repeat(24)], ["upload page, after saying something", up + "?said=none"], ["unsubscribe", un], ["the firm's page", "/f/" + T.S.firm.slug], ["a link that no longer works", "/u/" + T.S.firm.slug + "-" + "a".repeat(28)], ["no such firm", "/f/nosuchfirm"]] as [string, string][]) {
        await page.goto(W.url + path); await page.waitForLoadState("load"); await page.waitForTimeout(150);
        if (name === "upload page") { for (const d of await page.locator("details").all()) await d.evaluate((n) => { (n as HTMLDetailsElement).open = true; }); }   // everything a client can open is checked open
        await scan(page, tag + name, found);
      }
      await page.goto(W.url + un); await page.getByRole("link", { name: "Keep emails" }).click(); await page.waitForLoadState("load"); await scan(page, tag + "emails kept", found);
      await page.context().close();
    }
  } finally { await b.close(); }
  const bad = serious(found); assert.equal(bad.length, 0, "axe found serious or critical problems:" + say(bad));
  if (process.env.A11Y_ALL) console.log("moderate and minor:" + say(found.filter((x) => !serious([x]).length)));
}, { letters: true });
