# Reply to Neeter (draft, to send from Jordan)

To: Claudio Caldato · Re: Tallyhound and Neeter, your answers

Claudio, thank you for going through every row. Your answers changed our plan, so here is where we are, the answers to the questions you asked us, and the five things we need from you to keep going.

## Where this leaves January

Your answers tell us that the pieces we need (an agent we can instruct, white labelling, a firm level, letters in our exact wording, sending on our signal, replies delivered to us) are all work still to be done, with no date. We cannot put two firms' client mail on something that does not exist yet, so:

- **The pilot starts on January 15 without Neeter.** Tallyhound sends its letters itself.
- **We would still like to add Neeter during or after the pilot**, starting with one test mailbox, as soon as the agent exists. Nothing on our side has to be rebuilt for that: our adapter already speaks A2A to the specification attached.

## The agent, specified

You said the system will be reached through a Tallyhound-specific agent over A2A. Attached is `AGENT.md`, with `contract.json` for the exact fields. It is fourteen skills and four events. Each instruction is one A2A `message/send` with a single data part; there is no text for the agent to interpret and none we read back. Our side is built and tested against it, and the same tests run against your sandbox, so "done" is unambiguous.

One point of difference to settle early. You describe an agent that holds the CPA's template and follows a schedule. We need the opposite: **Tallyhound holds the wording and the schedule, and tells the agent "send this, now".** Our rules decide when a client is written to (holds, working days, a document that arrived an hour ago, an opt-out), and a second scheduler would send letters ours had cancelled.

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

1. **Tokens.** A refresh token from our Google or Microsoft app can only be renewed with our app's secret. So either we keep it and hand you short-lived access tokens, or you run the sign-in app under a Tallyhound-branded screen. We prefer the first. Which works for you?
2. **Mailbox permissions.** You list inbox read, and draft and send. Inbox read covers the whole mailbox. Our firms will ask whether it can be limited to mail on threads we started, or dropped entirely with the Reply-To design above.
3. **Security evidence.** We understand SOC 2 is not planned. A firm's insurer will still ask something. Would you complete a short security questionnaire and tell us whether an outside penetration test has been done?

## What we need from you

| # | What | By |
|---|---|---|
| 1 | Read `AGENT.md` and tell us which of the fourteen skills you will build, and a date for a sandbox agent with one test mailbox | December 12 |
| 2 | Tokens: access tokens from us, or your own sign-in app | December 12 |
| 3 | Reply-To on letters: yes or no. If no, how replies reach us | December 12 |
| 4 | A price basis for white-label use, and confirmation that the pilot is free | December 19 |
| 5 | Our data processing agreement (attached separately) reviewed, with your subprocessor list | December 19 |

A 45-minute call in the week of December 7 would settle most of this. Appointments (section 5) stay where we left them: after the pilot.

Jordan
