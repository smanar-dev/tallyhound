# Deploying Tallyhound

Round 16. What a host needs to run Tallyhound, written so it can be followed on Render, Fly, AWS or anything that runs a container. Nothing here has been done on a real host yet (ticket T-02).

## What runs

| Piece | How |
|---|---|
| Web service and timer | The `Dockerfile` at the repo root. One image. `TH_ROLE=web` or `TH_ROLE=worker` runs one of them; unset runs both in one process, which is enough for the pilot |
| Database | A managed Postgres, 16 or later, with encrypted disks and point-in-time recovery. The service brings the schema up to date each time it starts |
| Files | A private bucket that speaks the S3 API, with versioning OFF (a delete must be a delete) and no public access |
| Outside services | Twilio (texts), Postmark (email both ways), the Claude API |

Rehearsed on November 19 without a container runtime: a clean copy, `npm ci`, `npm run build`, `npm prune --omit=dev`, then started with `NODE_ENV=production` against an empty Postgres. The five migrations applied, `/healthz` answered and the sign-in page was served. That rehearsal found the database driver listed as a development-only package, which would have stopped a production install from starting. Fixed. The image itself has NOT been built: there was no Docker daemon here.

## Settings

Put every one of these in the host's secret store, never in the repo.

| Name | Needed | What it is |
|---|---|---|
| `NODE_ENV` | yes | `production`. Turns off the development shortcuts: sign-in links are never printed, files never rest on local disk |
| `APP_URL` | yes | The exact public address, for example `https://app.tallyhound.com`. Twilio signs requests against it, so a wrong value rejects every text |
| `LINK_HOST` | if different | The host clients see in their links, for example `go.tallyhound.com`. Letters and dots only matter here: no `https://`, no path. Point it at the same service |
| `PORT` | host sets it | Defaults to 3000 |
| `DATABASE_URL` | yes | Postgres connection string |
| `TH_MASTER_KEY` | yes | 32 random bytes, base64. Wraps every firm's data key. Losing it loses every firm's data; leaking it with a database copy exposes it. T-102 moves it into a cloud key service |
| `TH_LINK_SECRET` | yes | A long random string. Signs staff sign-in links |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT` | yes | The private bucket. `S3_ENDPOINT` only for a store that is not Amazon's. Credentials come from `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` |
| `TH_FILES_DIR` | no | Without `S3_BUCKET`, files are kept sealed in this folder (default `.data/files`). Development only |
| `POSTMARK_TOKEN`, `TH_SIGNIN_FROM` | yes | Sends client email and staff sign-in links. Production will not start without the token |
| `TH_INBOUND_AUTHSERV` | yes, before email replies are filed on their own | The authserv-id our inbound mail server writes at the start of its `Authentication-Results` header (several, comma-separated). Only that header is believed when deciding whether an email really comes from the client; a sender can write their own header further down. Until it is set, every inbound email waits for a person (it is never filed to a client on its own). Set it once T-112 confirms the id Postmark uses |
| `TH_TRUST_PROXY` | no | How many proxies sit in front of the service (default `1`, one load balancer; `0` when nothing does). Only those hops of `X-Forwarded-For` are believed for the per-address limits and the addresses kept in consent records. Too high, and anyone can choose their own address |
| `TH_KMS_KEY_ID`, `TH_KMS_REGION` | recommended | The master key in AWS KMS (a key id, ARN or alias). The region falls back to `AWS_REGION`. The service's role needs `kms:GenerateDataKey` and `kms:Decrypt` on that one key and nothing else, so it can use the key and never read it. Turn on automatic rotation on the key. Works from any host given AWS credentials in the usual variables. When this is set, `TH_MASTER_KEY` is only needed to open firms made before the move |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | for Drive | A Google Cloud OAuth client (type: web application) with the redirect address `<APP_URL>/api/storage/google/callback` and the single scope `drive.file`. Without these, firms hand off finished files as a zip |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_SOLO`, `STRIPE_PRICE_PRACTICE`, `STRIPE_PRICE_FIRM`, `STRIPE_PRICE_LARGE` | for card billing | In Stripe: one product per plan with a monthly price (the price ids go here; leave one out to keep that plan off sale), the customer portal switched on, email receipts switched on, and a webhook to `<APP_URL>/hooks/stripe` for `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed` and `invoice.paid`. Without these, plans are started with `npm run admin -- set-plan` and invoiced by hand |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | for OneDrive and SharePoint | A Microsoft Entra app registration (accounts in any organisation and personal accounts) with the redirect addresses `<APP_URL>/api/storage/onedrive/callback` and `<APP_URL>/api/storage/sharepoint/callback`, and the delegated permissions `Files.ReadWrite.AppFolder`, `Sites.ReadWrite.All` and `offline_access`. Many firms' Microsoft administrators must approve `Sites.ReadWrite.All` before SharePoint will connect |
| `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET` | for Dropbox | A Dropbox app of the "App folder" kind, with the redirect address `<APP_URL>/api/storage/dropbox/callback` and the permissions `files.content.write` and `files.content.read` |
| `TH_SIGNUP`, `TH_INBOX_DOMAIN`, `TH_PRICE_TEST` | no | `TH_SIGNUP=on` opens `/signup` to the public. `TH_INBOX_DOMAIN` is the domain new firms' Tallyhound addresses are made on (default `docs.tallyhound.com`; it must be the domain the inbound mail service receives for). `TH_PRICE_TEST=on` puts new sign-ups on the second price list, sold from `STRIPE_PRICE_<PLAN>_B`. `/quote` is always on |
| `POSTMARK_ACCOUNT_TOKEN` | for own-domain email | Postmark's account token (not the server token), used only to add and verify a firm's sending domain |
| `TH_VOICE` | no | `on` lets Tallyhound place recorded reminder calls through Twilio for firms that switch them on. Leave off until counsel has approved it |
| `TH_LINE_LOOKUP` | no | `off` stops the landline check (Twilio Lookup, a fraction of a cent per number, asked once). On whenever Twilio is connected |
| `TH_ALERT_EMAIL` | recommended | Where the developer is emailed when sends fail for a firm, a firm's turn on the timer fails, or an arriving message is lost after every retry. At most once an hour for the same trouble. Point an uptime check at `/healthz` as well: it answers 503 when the timer has not run for 10 minutes |
| `POSTMARK_HOOK_USER`, `POSTMARK_HOOK_PASSWORD` | for email in | The name and password inside the webhook address given to Postmark |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` | for texts | Without them texting is "not connected" and Tallyhound collects by email |
| `TH_MAIL_LAYER` | optional | Unset: client letters go from each firm's Tallyhound address through Postmark. `neeter`: letters go from each preparer's own mailbox through the mail layer (`docs/V2.md`); needs the three settings below and a Google or Microsoft sign-in app. `fake`: a stand-in in memory for a trial run; refused in production |
| `NEETER_BASE_URL`, `NEETER_PARTNER_KEY` | with `TH_MAIL_LAYER=neeter` | The layer's address and Tallyhound's partner key. Each firm's own key is made with it, sealed, and replaced every 90 days |
| `NEETER_WEBHOOK_SECRET` | with `TH_MAIL_LAYER=neeter` and replies pushed | At least 32 random characters, shared with the layer, which signs its calls to `/hooks/neeter` with it |
| `NEETER_SEND` | optional | `letters` (default): the layer sends Tallyhound's letter. `due_date`: the layer can only send its own follow-up on a due date; a pilot stopgap (`docs/neeter/RUNBOOK.md`) |
| `NEETER_TRANSPORT` | optional | `rest` (default): the layer is called as the REST contract says. `a2a`: the layer is an agent reached with the A2A protocol, which is what Neeter said it will offer (`docs/neeter/ANSWERS.md`). `NEETER_BASE_URL` is then the agent's URL. Same operations, same fields either way |
| `NEETER_REPLIES` | optional | `webhook` (default): the layer pushes replies to `/hooks/neeter`. `poll`: the timer fetches them. `reply_to`: the layer cannot hand replies over, so each letter carries a Reply-To of the firm's Tallyhound address and replies come in there (bounces and opt-outs are still pushed) |
| `NEETER_TOKENS` | optional | `access` (default, what Neeter asked for): the layer is given a short-lived access token for each mailbox and the timer sends a new one before it runs out; the long-lived permission never leaves Tallyhound. `refresh`: the long-lived permission is handed over, for a layer that runs its own sign-in app |
| `NEETER_TRACE` | optional | `on`: one log line per call to the layer, with its method, path without ids, status and time. No bodies |
| `TH_SYSTEM_NUMBER` | for text barks to staff | Tallyhound's own number, in E.164 form, on the same Twilio account. It must be a different number from every firm's client number. Without it nobody can add a mobile under My alerts, and barks go in the app and by email only. Point its incoming-message webhook at `/hooks/twilio` so a STOP from staff is honoured |
| `ANTHROPIC_API_KEY` | for reading | Without it documents go to a person and messages use the standard wording |
| `TH_MODEL_QUICK`, `TH_MODEL_DEFAULT` | no | Which models read documents and replies. Defaults: `claude-haiku-5-5` for quick reads, `claude-sonnet-5-5` for the rest. `npm run admin -- check-services` checks both names |
| `TH_MODEL_DAILY_CAP_USD` | no | Most the model may cost one firm in a day. Default 10 |
| `CLAMAV_HOST`, `CLAMAV_PORT` | recommended | A ClamAV daemon. Without it files are not scanned, and the log says so at start |

Generate the two secrets:

    node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # TH_MASTER_KEY
    node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))" # TH_LINK_SECRET

## After the first start

1. `GET /healthz` should answer `{"ok":true,...}` with the timer's last pass and the queue counts. Point the host's health check at it.
2. Create the first firm: `npm run admin -- create-firm ...` (see `apps/server/README.md`). It starts unchecked; `firm-check` lets it send.
3. Give the providers their webhook addresses. The table is in `apps/server/README.md`, "Connecting the providers".
4. Send one text, one email and one photo through staging before any firm is created on production (T-136).

## What to watch

- `queue.dead` in `/healthz` above zero: an inbound message could not be processed after five tries and is waiting under Unknown senders.
- `worker.lastPass` older than ten minutes: the timer has stopped. Reminders and scheduled deletion stop with it.
- Log events `send_failed`, `tick_failed`, `queue_dead`, `model_cap_reached`, `hook_rejected`. Logs carry event names and ids only, never a message, a document or an address.

## Not done

Scheduling `tools/backup.sh` nightly and repeating the restore drill on this host (`docs/BACKUP.md`), an uptime check on `/healthz`, a second region, and a staging environment separate from production.

## Looking at how it is running

- `npm run admin -- status` prints one line per firm: last tick, messages sent and failed today, model calls, model errors and model cost today, and the last error.
- `npm run admin -- usage --month 2027-02` prints what each firm used that month and what it cost us, from the engine's rates.
- The tables behind these (`firm_status`, `usage_monthly`, `model_calls`) hold counts, times and outcomes only, and sit outside each firm's sealed state, so they survive a restore of it.
- Not built in: an error tracker. The service writes one JSON line per event to standard output; send that to the host's log search and alert on `tick_failed`, `worker_failed`, `act_failed` and `watch_failed`.
