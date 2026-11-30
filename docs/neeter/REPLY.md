# Reply to Neeter (draft, to send from Jordan)

To: Claudio Caldato · Re: Tallyhound and Neeter, your answers

Claudio, thank you for going through every row. Your answers changed our plan, so here is where we are, the answers to the questions you asked us, and the five things we need from you.

## We are going ahead with Neeter for the pilot

Two firms, about four CPAs, from January 15 to April 15. Our counsel has reviewed the mailbox permissions and your security answers and approved going ahead. So the question is no longer whether, but what has to exist by when.

Your answers tell us that the pieces we need are still to be built on your side: the agent, white labelling, letters in our exact wording, sending on our signal. Our side is finished and tested, so nothing will wait on us:

- our server already speaks A2A to the specification attached (`AGENT.md`, with `contract.json` for the exact fields);
- we already hand over a short-lived access token for each mailbox and renew it, as you asked. You never need the CPA to sign in to anything of yours;
- the same tests we run here run against your sandbox, so "done" is unambiguous.

## The agent, specified

`AGENT.md` is fifteen skills and four events. Each instruction is one A2A `message/send` with a single data part; there is no text for the agent to interpret and none we read back. The section "What the pilot needs first" puts them in the order that gets a real letter out soonest.

One point of difference to settle early. You describe an agent that holds the CPA's template and follows a schedule. We need the opposite: **Tallyhound holds the wording and the schedule, and tells the agent "send this, now".** Our rules decide when a client is written to (holds, working days, a document that arrived an hour ago, an opt-out), and a second scheduler would send letters ours had cancelled.

## Dates

| By | What |
|---|---|
| Week of December 7 | A 45-minute call to agree the pilot's skills and these dates |
| December 19 | A sandbox agent that takes `provision`, `setToken`, `createProject`, `createTask` and `sendLetter`, and sends one real letter from a test mailbox exactly as we wrote it, with no notice and no signature |
| January 4 | The sandbox passes our tests; bounces and opt-outs reach us; replies reach us, or we use Reply-To (below) |
| January 8 | Both firms' CPAs connected, one test letter each |
| January 15 | Pilot starts |

If December 19 is not possible, please tell us now what is.

## Your questions

**"Why do you need to access replies?" (Q5)** Because clients answer the letter. They attach the document, say "I'll send it after the 15th", say they sold the house, ask a tax question, or ask us to stop. Each of those changes what Tallyhound does next, and an opt-out has to stop every letter at once. If replies stay in the CPA's inbox unseen, we keep chasing a client who has already answered.

There is a simpler design if reading mail is the hard part: **Neeter does not read mail at all.** Letters go out from the CPA's address with a Reply-To that points at the firm's Tallyhound address, and replies come straight to us. Neeter would then need permission to send only, not to read the inbox. That is also far easier for a firm to accept. Would you support a Reply-To header on `sendLetter`?

**"Why would each CPA need a standalone assistant?" (R2)** Because a letter leaves from one person's own mailbox, with that person's consent, and that person can disconnect it. Routing by context decides who receives a message; it cannot decide whose address a letter is sent from.

**"Idempotency: need more details." (R17)** If our request times out we send it again, and a client must not get the same letter twice. With A2A the `messageId` is the key: a `messageId` you have seen before changes nothing and returns the first answer.

**"Who should the registered users be?" (R19)** For Neeter's purposes, nobody at the firm. The CPA signs in to Tallyhound and never to Neeter, and Neeter sends the CPA nothing. If your system needs a registered user per assistant, it should be an account we create and control.

**"What is the problem with sending limits?" (Q13)** A firm that starts 1,000 clients on one morning would hit Google's and Microsoft's daily limits on the CPA's mailbox, and the CPA's own email would stop working. Tallyhound already spreads letters out per mailbox, so we do not need you to throttle. We only need you not to add sends of your own.

**"What threat is separating data per firm trying to prevent?" (S8)** One firm's data being read with another firm's access, through a bug or a leaked key. Our customers have to show their insurer that a vendor keeps each firm's data apart. A key per customer is the usual evidence; if you separate tenants another way, a short description of how is what we need.

**"Named only as our subprocessor: not sure I understand." (W4)** The firm's contract is with Tallyhound. The law requires us to tell the firm which other companies handle its data, so Neeter is named once, in that list, and nowhere a CPA or client would see it day to day. We are asking whether you are comfortable being listed there.

## Three things your answers raise

1. **Tokens: settled.** You asked for valid access tokens, and that is what we send: one with `provision`, and a new one with `setToken` before each runs out. We keep the long-lived permission, because it can only be renewed with our app's secret.
2. **Reply-To.** If handing us replies is hard, it does not have to be built for January. Would you support a Reply-To header on `sendLetter`? Replies would then come straight to the firm's Tallyhound address, and the agent would only ever send.
3. **Security evidence.** We understand SOC 2 is not planned, and our counsel has accepted that for the pilot. A firm's insurer may still ask something. Would you complete a short security questionnaire and tell us whether an outside penetration test has been done?

## What we need from you

| # | What | By |
|---|---|---|
| 1 | Read `AGENT.md` and confirm the dates above, or give us yours | December 8 |
| 2 | The agent's URL and how it authenticates us; a sandbox key | December 12 |
| 3 | Reply-To on letters: yes or no. If no, how replies reach us | December 12 |
| 4 | A price basis for white-label use, and confirmation that the pilot is free | December 19 |
| 5 | Our data processing agreement (attached separately) reviewed, with your subprocessor list | December 19 |

Appointments (section 5) stay where we left them: after the pilot.

Jordan
