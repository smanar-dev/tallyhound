# The Tallyhound agent: what Neeter's intermediate agent must do

For Neeter. You told us there will be no REST interface and that a Tallyhound-specific agent, reached with A2A, will sit between our server and Neeter. This is the whole of what that agent has to do. It is deliberately small: the agent carries out instructions and reports events. It decides nothing and writes nothing.

`contract.json` in this folder is the exact version: every operation, every field, every example. Its `x-a2a` section says how each travels over A2A. Our adapter and its tests are already written to it, so a sandbox that passes `npm run test:layer` is finished.

## The rule

Tallyhound is the record and makes every decision: what to ask for, when, in which words, and whether a document counts. The agent must never:

- write or change a letter. Subject and body are sent exactly as given;
- send a client anything we did not ask for with `sendLetter`;
- answer a client's reply, or the CPA;
- add a signature, an AI notice, a footer or a tracking link;
- email the CPA. Tallyhound sends its own morning summary;
- ask us a question back. A request it cannot do is refused, with a reason.

## How we call it

One HTTPS POST per instruction to the agent's URL: JSON-RPC 2.0, method `message/send`, `configuration.blocking` true, a bearer key in `Authorization`.

- The message has role `user` and **one data part**. Its data is an object: `op` names the skill, and the other fields are that skill's inputs. We send no text part, and there is nothing to interpret.
- **`messageId` makes a repeat harmless.** If you have seen a `messageId` before, change nothing and return what you returned the first time. We repeat a message with the same `messageId` after a time-out, and for up to a day for a letter. This is the answer to "idempotency: need more details".
- Answer with a message, or a task in state `completed`, carrying **one data part**: the skill's result. We read only that. Text you add is ignored.
- A task in state `failed`, `rejected`, `canceled`, `input-required` or `auth-required` means "refused". Any other state means "not finished", and we ask again later with the same `messageId`. Not found is JSON-RPC error `-32001`.

```json
{ "jsonrpc": "2.0", "id": "m_7f3a", "method": "message/send", "params": {
  "message": { "kind": "message", "role": "user", "messageId": "m_7f3a", "parts": [ { "kind": "data", "data": {
    "op": "sendLetter", "assistant_id": "as_1", "project_id": "pr_22",
    "to": "maria@x.example", "subject": "2 documents for your 2026 tax return",
    "body": "Hi Maria,\n\nTo prepare your 2026 return we still need: ...",
    "thread_id": null, "list_unsubscribe": "https://send.example/e/...", "send_now": true, "add_signature": false } } ] },
  "configuration": { "blocking": true, "acceptedOutputModes": ["application/json"] } } }
```

```json
{ "jsonrpc": "2.0", "id": "m_7f3a", "result": { "kind": "task", "id": "t_91", "status": { "state": "completed" },
  "artifacts": [ { "artifactId": "a1", "parts": [ { "kind": "data", "data": { "id": "lt_501", "thread_id": "th_88" } } ] } ] } }
```

## The fifteen skills

| Skill (`op`) | What it does | Needs something Neeter does not have today |
|---|---|---|
| `whoAmI` | Says which partner the key belongs to. Our connection check | |
| `makeFirmKey`, `revokeFirmKey` | A key limited to one firm's mailboxes, replaced every 90 days | A firm level (white labelling) |
| `provision` | Makes the assistant for one CPA's mailbox from an access token for the permission the CPA gave Tallyhound. No Neeter sign-in, no Neeter screen. One assistant per mailbox | Storing our tokens; white labelling |
| `setToken` | A fresh short-lived access token for one mailbox. We send one before the last runs out | Storing our tokens |
| `remove` | Removes an assistant and everything it holds. Sending and reading stop at once | The stop signal |
| `createProject`, `updateProject`, `getProject`, `forgetProject` | One project per client. `getProject` returns its tasks and every status change, for our nightly comparison | Provisioning |
| `createTask`, `updateTask` | One task per document owed. Statuses: Open, Completed, Done, On hold, Canceled | Provisioning |
| `sendLetter` | Sends one email now, from the CPA's own address, exactly as given, on the thread given. Returns the message id and the thread id | Sending as the user without a click; no notice; our wording |
| `setDueDate` | Only for the stopgap in which Neeter sends its own follow-up | |
| `listEvents` | The events since a cursor, when you cannot call us | |

## What it tells us

POST to `https://<our host>/hooks/neeter`, signed as `contract.json` says (HMAC of the body with the shared secret, and a five-minute window). Send either the event object itself or an A2A push notification whose data parts are each one event.

| Event | When | Fields |
|---|---|---|
| `reply` | A client replied on a thread we started | `from`, `thread_id`, `at`, `text`, `sender_verified` when the provider's DMARC or aligned DKIM check passed, `attachment_count`, and the files themselves when you can hand them over |
| `bounce` | A letter came back | `to` |
| `opt_out` | Someone asked Neeter itself to stop writing to them | `to` |
| `ping` | A test | |

A reply is filed to a client only when it is on that client's thread or `sender_verified` is true. Anything else waits for a person. `proposed_status` may be sent but is never acted on.

## Tokens

You said Neeter needs valid access tokens, so that is what it gets. Tallyhound owns the Google and Microsoft sign-in apps (the consent screen says Tallyhound) and keeps each CPA's long-lived permission. `provision` carries a short-lived access token and when it expires. Before it runs out we call `setToken` with the next one. Use the newest token you have been given; never ask the CPA to sign in.

The permissions behind the token are send, and read (Gmail: `gmail.send`, `gmail.readonly`; Microsoft: `Mail.Send`, `Mail.Read`). There is no calendar permission in the pilot.

## What the pilot needs first

In this order, so that a real letter can go as early as possible:

1. `whoAmI`, `provision`, `setToken`, `remove`
2. `createProject`, `createTask`, `sendLetter`: one real letter from a test mailbox, exactly as written, with no notice and no signature
3. `updateProject`, `updateTask`, `getProject`, `forgetProject`
4. Events: `bounce` and `opt_out`; then `reply`, or tell us to use Reply-To instead
5. `makeFirmKey`, `revokeFirmKey`. Until you have a firm level these may hand back the partner key

`setDueDate` and `listEvents` are only needed if 2 or 4 cannot be done.

## What we need you to confirm

1. The agent's URL, and how it authenticates us (a bearer key is assumed).
2. That a `messageId` seen before changes nothing.
3. Dates for the pilot's skills (below).
4. Whether you will call our webhook, or we ask with `listEvents`.
5. Reply-To on `sendLetter`: yes or no.
