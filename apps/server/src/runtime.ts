// Reads the environment and builds the real thing: Postgres, sealed storage, senders, the model. Used by main.ts and admin.ts.
import pg from "pg";
import { mkdirSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { claude, forFirm, trackFirm } from "./model.ts";
import { createApp, kitCrypto, kitEmailOut, kitPostgres, kitTwilio, type Sender, type TwilioAdapter } from "./kit.ts";
import { postgresAuthStore } from "./authstore.ts";
import { createSignIn, firmSecrets, type Mailer } from "./signin.ts";
import { createNotifier, type StaffMailer } from "./notify.ts";
import { createWatch, postgresOpsStore } from "./ops.ts";
import { createFirms } from "./firms.ts";
import { createInbox, postgresQueue } from "./queue.ts";
import { handlers } from "./hooks.ts";
import { pdfCut, pdfPages, prepareOpts } from "./files.ts";
import { readWithModel } from "./priorread.ts";
import { guarded, type MailLayer } from "./maillayer.ts";
import { createMailboxes, layerKeys, postgresMailboxStore } from "./mailbox.ts";
import { neeter } from "./integrations/neeter/index.ts";
import { fakeLayer } from "./integrations/neeter/fake.ts";
import { layerEvent } from "./layerevents.ts";
import { s3Bucket } from "./bucket.ts";
import { kmsKeyring } from "./keys.ts";
import { createClosure } from "./closure.ts";
import { twilioLookup } from "./lookup.ts";
import { createAsk } from "./ask.ts";
import { createCleanup, postgresCleanupStore } from "./twiliocleanup.ts";
import { createPrior } from "./prior.ts";
import { kitPrompts } from "./kit.ts";
import { twilioVoice } from "./voice.ts";
import { createDomains } from "./domain.ts";
import { postgresSignupStore } from "./signup.ts";
import { createBilling, postgresBillingStore } from "./billing.ts";
import { createStorage, postgresStorageStore } from "./storage.ts";
import { createEngine, wallTime, type Engine } from "./kit.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const env = (k: string) => (process.env[k] || "").trim();
function need(k: string): string { const v = env(k); if (!v) throw new Error("Set " + k + " (see apps/server/README.md)"); return v; }

// Sealed file bytes on local disk. For development and the first staging box only: production uses a private bucket (T-11).
function diskBucket(dir: string) {
  mkdirSync(dir, { recursive: true }); const p = (key: string) => join(dir, key.replace(/[^a-zA-Z0-9_]/g, "_"));
  return { async put(key: string, bytes: Buffer) { await writeFile(p(key), bytes); }, async get(key: string) { try { return await readFile(p(key)); } catch { return null; } }, async del(key: string) { try { await unlink(p(key)); } catch { /* already gone */ } } };
}
// A provider that has not been connected yet. The pipeline records the failure and tells the firm; nothing is pretended.
const notConnected = (what: string): Sender => ({ async send() { throw new Error(what + " is not connected yet"); } });

/** The mail layer's operator checks (preflight, admin). They read the layer's own settings, so they live here, where CLAUDE.md lets its name
    appear; preflight.ts and admin.ts only see "the mail layer" (audit). */
export const layerOps = {
  real: (get: (k: string) => string = env) => get("TH_MAIL_LAYER") === "neeter",
  hookPath: "/hooks/neeter",
  pingSecret: () => env("NEETER_WEBHOOK_SECRET"),
  polled: () => env("NEETER_REPLIES") === "poll",
  /** The layer's settings checked for sense. Throws a sentence when one is wrong; returns notes for the operator when all are right. */
  settings(get: (k: string) => string = env): string {
    if (get("TH_MAIL_LAYER") === "fake") return "the stand-in, held in memory. For a trial run only";
    const poll = get("NEETER_REPLIES") === "poll", app = get("APP_URL").replace(/\/$/, "");
    const miss = ["NEETER_BASE_URL", "NEETER_PARTNER_KEY"].concat(poll ? [] : ["NEETER_WEBHOOK_SECRET"]).filter((k) => !get(k)); if (miss.length) throw new Error("missing " + miss.join(", "));
    if (!/^https:\/\//.test(get("NEETER_BASE_URL"))) throw new Error("the mail layer's base address must start with https://");
    if (!poll && get("NEETER_WEBHOOK_SECRET").length < 32) throw new Error("the mail layer's webhook secret is shorter than 32 characters");
    if (get("NEETER_TRANSPORT") && !["rest", "a2a"].includes(get("NEETER_TRANSPORT"))) throw new Error("NEETER_TRANSPORT must be rest or a2a");
    if (get("NEETER_TOKENS") && !["access", "refresh"].includes(get("NEETER_TOKENS"))) throw new Error("NEETER_TOKENS must be access or refresh");
    return ["spoken to " + (get("NEETER_TRANSPORT") === "a2a" ? "as an agent (A2A)" : "over REST"), "letters " + (get("NEETER_SEND") === "due_date" ? "by DUE DATE (the layer's own wording; pilot stopgap)" : "sent in Tallyhound's words"), "replies " + (get("NEETER_REPLIES") === "reply_to" ? "sent by the client straight to the firm's Tallyhound address (Reply-To); bounces and opt-outs pushed to " + app + "/hooks/neeter" : poll ? "fetched by the timer" : "pushed to " + app + "/hooks/neeter")].join("; ");
  }
};
export function runtime() {
  // A .env file beside package.json is read when there is one, so running locally needs no extra step. Variables already set win.
  if (process.env.NODE_ENV !== "production" && existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));
  const production = env("NODE_ENV") === "production", appUrl = env("APP_URL") || "http://localhost:" + (env("PORT") || "3000");
  const pool = new pg.Pool({ connectionString: need("DATABASE_URL"), max: 10 });
  // The master key (T-102). With TH_KMS_KEY_ID it lives in AWS KMS and this service can use it but never read it; TH_MASTER_KEY,
  // if still set, only opens firms made before the move. Without TH_KMS_KEY_ID the key is TH_MASTER_KEY itself: fine for
  // development, and said out loud at every start in production.
  const local = env("TH_MASTER_KEY") ? kitCrypto.localKeyring(env("TH_MASTER_KEY")) : undefined;
  const keyring = env("TH_KMS_KEY_ID") ? kmsKeyring({ keyId: env("TH_KMS_KEY_ID")!, region: env("TH_KMS_REGION") || env("AWS_REGION") || undefined, before: local }) : local || kitCrypto.localKeyring(need("TH_MASTER_KEY"));
  if (production && !env("TH_KMS_KEY_ID")) console.log(JSON.stringify({ at: new Date().toISOString(), event: "master_key_in_environment", note: "Set TH_KMS_KEY_ID to keep the master key in the key service" }));
  // Files: a private S3-compatible bucket when S3_BUCKET is set. Local disk otherwise, which production refuses.
  if (production && !env("S3_BUCKET")) throw new Error("Set S3_BUCKET: production keeps files in a private bucket, not on the server's disk");
  const bucket = env("S3_BUCKET") ? s3Bucket({ bucket: env("S3_BUCKET"), region: env("S3_REGION") || undefined, endpoint: env("S3_ENDPOINT") || undefined }) : diskBucket(env("TH_FILES_DIR") || join(ROOT, ".data/files"));
  const store = trackFirm(kitCrypto.encryptedStore(kitPostgres.postgresStore(pool, bucket, { parts: true }), keyring));
  const auth = postgresAuthStore(pool), clock = () => new Date();
  // Ids and outcomes only. The kit names an unconfirmed sender when it logs one; an address never reaches the log.
  const log = (event: string, ...ids: unknown[]) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ids: ids.map((v) => (typeof v === "string" && v.includes("@") ? "[address]" : v)) }));
  const twilio: TwilioAdapter | null = env("TWILIO_ACCOUNT_SID") ? kitTwilio.twilio({ accountSid: env("TWILIO_ACCOUNT_SID"), authToken: need("TWILIO_AUTH_TOKEN"), messagingServiceSid: need("TWILIO_MESSAGING_SERVICE_SID") }) : null;
  const sms = twilio || notConnected("Texting");
  const lookup = env("TWILIO_ACCOUNT_SID") && env("TH_LINE_LOOKUP") !== "off" ? twilioLookup({ accountSid: env("TWILIO_ACCOUNT_SID")!, authToken: need("TWILIO_AUTH_TOKEN") }) : null;   // T-119, a fraction of a cent a number, once
  const email = env("POSTMARK_TOKEN") ? kitEmailOut.postmark({ serverToken: env("POSTMARK_TOKEN") }) : notConnected("Email");
  const ops = postgresOpsStore(pool);
  const ai = env("ANTHROPIC_API_KEY") ? claude({ apiKey: env("ANTHROPIC_API_KEY"), dailyCapUsd: +(env("TH_MODEL_DAILY_CAP_USD") || 10), log, record: (c) => { void ops.modelCall(c).catch((err: Error) => log("model_record_failed", c.firmId, err.message)); } }) : null;   // no key: rules and standard wording
  // A firm's own storage (T-111). Each service is on once its keys are set: GOOGLE_CLIENT_ID, MICROSOFT_CLIENT_ID (OneDrive and SharePoint), DROPBOX_APP_KEY, each with its secret. With none, finished files are handed off as a zip.
  const keysOf = (id: string, secret: string) => (env(id) ? { clientId: env(id)!, clientSecret: need(secret) } : undefined), sk = { google: keysOf("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"), microsoft: keysOf("MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"), dropbox: keysOf("DROPBOX_APP_KEY", "DROPBOX_APP_SECRET") };
  const storage = sk.google || sk.microsoft || sk.dropbox ? createStorage({ store: postgresStorageStore(pool), secrets: firmSecrets(store, keyring, kitCrypto), ...sk, appUrl, stateSecret: need("TH_LINK_SECRET"), clock, log }) : undefined;
  const voice = env("TWILIO_ACCOUNT_SID") && env("TH_VOICE") === "on" ? twilioVoice({ accountSid: env("TWILIO_ACCOUNT_SID")!, authToken: need("TWILIO_AUTH_TOKEN") }) : undefined;   // T-50: off unless TH_VOICE=on
  // v2: the mail layer (docs/V2.md). TH_MAIL_LAYER=neeter sends each firm's letters from its preparers' own mailboxes; it needs the
  // layer's address and keys and a Google or Microsoft sign-in app. Left unset, letters go from each firm's Tallyhound address
  // through Tallyhound's own mail service, which needs none of that. "fake" is a stand-in held in memory, for a trial run on one machine.
  const layerName = env("TH_MAIL_LAYER") || "", mailboxStore = postgresMailboxStore(pool), secrets0 = firmSecrets(store, keyring, kitCrypto);
  if (layerName && !["neeter", "fake"].includes(layerName)) throw new Error("TH_MAIL_LAYER must be neeter, fake or unset");
  if (layerName === "fake" && production) throw new Error("TH_MAIL_LAYER=fake is for a trial run on one machine, not for production");
  if (layerName && !sk.google && !sk.microsoft) throw new Error("TH_MAIL_LAYER needs a sign-in app: set GOOGLE_CLIENT_ID or MICROSOFT_CLIENT_ID with its secret");
  // How Neeter answered the four questions (docs/neeter/RUNBOOK.md): it sends our letter, or only its own follow-up on a due date;
  // it calls us with replies, or we ask it every few minutes.
  const layerSend = (env("NEETER_SEND") || "letters") as "letters" | "due_date", layerReplies = (env("NEETER_REPLIES") || "webhook") as "webhook" | "poll" | "reply_to";
  if (!["letters", "due_date"].includes(layerSend)) throw new Error("NEETER_SEND must be letters or due_date"); if (!["webhook", "poll", "reply_to"].includes(layerReplies)) throw new Error("NEETER_REPLIES must be webhook, poll or reply_to");
  const layerRaw: MailLayer | undefined = layerName === "neeter" ? neeter({ baseUrl: need("NEETER_BASE_URL"), partnerKey: need("NEETER_PARTNER_KEY"), keys: layerKeys(mailboxStore, secrets0), clock, log, send: layerSend, transport: env("NEETER_TRANSPORT") === "a2a" ? "a2a" : "rest", tokens: env("NEETER_TOKENS") === "refresh" ? "refresh" : "access", replyTo: env("NEETER_REPLIES") === "reply_to", trace: env("NEETER_TRACE") === "on" }) : layerName === "fake" ? fakeLayer(clock) : undefined;
  const mailboxes = layerRaw ? createMailboxes({ store: mailboxStore, secrets: secrets0, layer: guarded(layerRaw), google: sk.google, microsoft: sk.microsoft, appUrl, stateSecret: need("TH_LINK_SECRET"), clock, log }) : undefined;
  const app = createApp({ store, sms, email, ai, clock, log, files: storage ? storage.files : undefined, voice, cut: pdfCut, layer: mailboxes ? mailboxes.pipeline : undefined });
  if (mailboxes) mailboxes.onChange(async (firmId, userId, info) => { await app.withFirm(firmId, (T: Engine) => T.setMailbox(userId, info)); });
  if (production && !env("POSTMARK_TOKEN")) throw new Error("Set POSTMARK_TOKEN: without it nobody can be sent a sign-in link");
  const mailer: Mailer & StaffMailer = env("POSTMARK_TOKEN")
    ? { async signInLink(to, url) { await email.send({ from: need("TH_SIGNIN_FROM"), fromName: "Tallyhound", to, subject: "Your Tallyhound sign-in link", body: "Open this link to sign in to Tallyhound. It works once and expires in 15 minutes.\n\n" + url + "\n\nIf you did not ask for this, ignore this email." }); },
        async staff(to, subject, body) { await email.send({ from: need("TH_SIGNIN_FROM"), fromName: "Tallyhound", to, subject, body }); },
        async locked(to, minutes) { await email.send({ from: need("TH_SIGNIN_FROM"), fromName: "Tallyhound", to, subject: "Tallyhound sign-in is locked for " + minutes + " minutes", body: "Someone entered the wrong sign-in code for your Tallyhound account several times, so sign-in is locked for " + minutes + " minutes. Nothing else has changed.\n\nIf that was you, wait and then ask for a new sign-in link. If it was not you, tell your firm's owner: someone may have reached your email." }); } }
    : { async signInLink(to, url) { console.log("\n  Sign-in link for " + to + " (development only, no email service connected):\n  " + url + "\n"); }, async locked(to, minutes) { console.log("  Sign-in locked for " + to + " for " + minutes + " minutes"); }, async staff(to, subject) { console.log("  Staff email not sent (no email service connected): " + subject.replace(/^\S+ \S+ /, "")); } };
  const signIn = createSignIn({ auth, secrets: firmSecrets(store, keyring, kitCrypto), mailer, linkSecret: need("TH_LINK_SECRET"), appUrl, clock });
  const firms = createFirms({ app, auth, store, clock, linkHost: env("LINK_HOST") || new URL(appUrl).host, letters: true, mail: mailboxes ? "mailbox" : "own" });
  const prepare = prepareOpts({ clamav: env("CLAMAV_HOST") ? { host: env("CLAMAV_HOST"), port: +(env("CLAMAV_PORT") || 3310) } : undefined });
  if (production && !env("CLAMAV_HOST")) log("warning_no_virus_scanner");
  // Card billing (T-81). On once STRIPE_SECRET_KEY is set, with the webhook secret and one price id per plan on offer.
  const prices: Record<string, string> = {}, pricesB: Record<string, string> = {}; for (const p of ["Solo", "Practice", "Firm", "Large"]) { const id = env("STRIPE_PRICE_" + p.toUpperCase()); if (id) prices[p] = id; const idB = env("STRIPE_PRICE_" + p.toUpperCase() + "_B"); if (idB) pricesB[p] = idB; }
  const billing = env("STRIPE_SECRET_KEY") ? createBilling({ store: postgresBillingStore(pool), app, secretKey: env("STRIPE_SECRET_KEY")!, webhookSecret: need("STRIPE_WEBHOOK_SECRET"), prices, pricesB, appUrl, clock, log }) : undefined;
  if (billing && !Object.keys(prices).length) throw new Error("Set STRIPE_PRICE_SOLO, STRIPE_PRICE_PRACTICE, STRIPE_PRICE_FIRM or STRIPE_PRICE_LARGE: card billing has no plan to sell");
  const cleanup = env("TWILIO_ACCOUNT_SID") ? createCleanup({ store: postgresCleanupStore(pool), accountSid: env("TWILIO_ACCOUNT_SID")!, authToken: need("TWILIO_AUTH_TOKEN"), clock, log, tell: env("TH_ALERT_EMAIL") ? (what) => mailer.staff(env("TH_ALERT_EMAIL")!, "Tallyhound: " + what, what) : undefined }) : undefined;   // T-108
  const inbox = createInbox({ queue: postgresQueue(pool), store, app, handlers: handlers({ app, twilio, prepare, cleanup }), clock, log });
  // TH-BRK-10: Tallyhound's own number for texting staff who asked for it. A separate number from every firm's client number.
  const systemSms = twilio && env("TH_SYSTEM_NUMBER") ? { number: env("TH_SYSTEM_NUMBER")!, send: async (to: string, body: string) => { await twilio.send({ from: env("TH_SYSTEM_NUMBER")!, to, body, idempotencyKey: "staff:" + to + ":" + Date.now() }); } } : undefined;
  const hooks = { cleanup, store, inbox, twilioAuthToken: env("TWILIO_AUTH_TOKEN") || undefined, postmarkHook: env("POSTMARK_HOOK_PASSWORD") ? { user: env("POSTMARK_HOOK_USER") || "postmark", pass: env("POSTMARK_HOOK_PASSWORD") } : undefined };
  return { systemSms, production, appUrl, pool, store, auth, app, signIn, firms, inbox, hooks, prepare, clock, log, root: ROOT, bucket, keyring, sms, email, twilioOn: !!twilio, emailOn: !!env("POSTMARK_TOKEN"), mailer, notify: createNotifier({ appUrl }), ops, lookup, storage, billing, cleanup, voiceOn: !!voice, mailboxes, layerHook: layerName === "neeter" && layerReplies === "webhook" ? { secret: need("NEETER_WEBHOOK_SECRET") } : undefined, layerMode: layerName ? { name: layerName, send: layerSend, replies: layerReplies } : null,
    layerPoll: mailboxes && (layerName === "fake" || layerReplies === "poll") ? (firmId: string) => mailboxes.poll(firmId, (e) => layerEvent({ app, firmOfAssistant: (a) => mailboxes.firmOfAssistant(a), prepare, log }, e)) : undefined,
    readModel: ai ? (firmId: string, pdf: Buffer, why: "unreadable" | "nothing_found") => readWithModel({ render: pdfPages, ask: (f, prompt, images) => forFirm(f, () => ai.json(prompt, { images, tier: "default" })), forms: Object.keys(createEngine().FORMS) }, firmId, pdf, why) : undefined,
    prior: ai ? createPrior({ read: (firmId, prompt, images) => forFirm(firmId, () => ai.json(prompt, { images, tier: "default" })), prompt: () => kitPrompts.priorReturn(), forms: () => createEngine().FORMS }) : undefined,   // T-46
    domains: env("POSTMARK_ACCOUNT_TOKEN") ? createDomains({ app, accountToken: env("POSTMARK_ACCOUNT_TOKEN")!, log }) : undefined,   // T-110
    // Public sign-up (TH_SIGNUP=on) and the price page. New sign-ups go on the second price list when TH_PRICE_TEST=on (T-97).
    signup: { store: postgresSignupStore(pool), open: env("TH_SIGNUP") === "on", inboxDomain: env("TH_INBOX_DOMAIN") || "docs.tallyhound.com", priceBook: (env("TH_PRICE_TEST") === "on" ? "B" : "A") as "A" | "B", clock, inboxTaken: async (a: string) => !!(await store.firmIdByInbox(a)), mail: (to: string, subject: string, body: string) => mailer.staff(to, subject, body), tell: env("TH_ALERT_EMAIL") ? (subject: string, body: string) => mailer.staff(env("TH_ALERT_EMAIL")!, "Tallyhound: " + subject, body) : undefined },
    ask: ai ? createAsk({ model: ai, readState: (id) => store.readState(id), createEngine, wallNow: (T) => (T.S.firm.iana ? wallTime(clock(), T.S.firm.iana) : clock()) }) : undefined, closure: createClosure({ store, auth, markers: bucket, clock, log, beforeDestroy: mailboxes ? (id) => mailboxes.removeAll(id) : undefined }),
    // TH_ALERT_EMAIL: where the developer is told that sends are failing, a firm's turn failed, or an arriving message was lost.
    watch: env("TH_ALERT_EMAIL") ? createWatch({ to: env("TH_ALERT_EMAIL")!, send: (to, subject, body) => mailer.staff(to, subject, body), clock, log }) : undefined };
}

// Brings an empty or older database up to date. Safe to run on every deploy.
export async function migrate(pool: pg.Pool, root = ROOT): Promise<string[]> {
  const done: string[] = [], c = await pool.connect();
  try {
    await c.query("create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())");
    const has = new Set((await c.query("select name from schema_migrations")).rows.map((r) => r.name as string));
    const dir = join(root, "db/migrations"), list: [string, string][] = [["001_schema.sql", join(root, "db/schema.sql")]];
    if (existsSync(dir)) for (const n of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) list.push([n, join(dir, n)]);
    for (const [name, file] of list) {
      if (has.has(name)) continue;
      // A database set up by hand from schema.sql before migrations existed already has the tables.
      if (name === "001_schema.sql" && (await c.query("select to_regclass('firms') as t")).rows[0].t) { await c.query("insert into schema_migrations (name) values ($1)", [name]); continue; }
      await c.query("begin");
      try { await c.query(readFileSync(file, "utf8")); await c.query("insert into schema_migrations (name) values ($1)", [name]); await c.query("commit"); done.push(name); }
      catch (err) { await c.query("rollback"); throw err; }
    }
  } finally { c.release(); }
  return done;
}
