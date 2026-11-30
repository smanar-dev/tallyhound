# What Neeter answered (received November 30, 2026)

Claudio Caldato wrote his answers into "Tallyhound and Neeter: requirements and questions for Claudio" (sent November 25). This is what they come to, requirement by requirement, and what Tallyhound does about each. `REPLY.md` is the answer to send back; `AGENT.md` is the specification for the agent Neeter says it will build.

## The short version

**Neeter cannot carry the January 15 pilot as designed.** Nothing we need exists today as something our server can call. Neeter will offer no REST interface: everything is to go through a Tallyhound-specific "intermediate agent", built by Neeter and reached with the A2A protocol. That agent, white labelling, a firm level, letters in our wording, sending on our signal, delivering replies, throttling and provisioning are all work Neeter has not started, with no date. Asked whether two firms could be live on January 8, the answer was "we need to refine the requirements more". Price is "to be defined".

**The pilot does not depend on it.** With `TH_MAIL_LAYER` unset every firm is email-first and its letters go from its Tallyhound address. That path is built and tested. Neeter becomes something to add when its agent exists.

## The eight that decide January

| # | We asked | Neeter answered | Where that leaves us |
|---|---|---|---|
| Q1, R4 | Do letters go from the CPA's own mailbox? | Mail goes from the **assistant's** inbox. It goes from the user's inbox only if the user enables "Draft-ing". Or the assistant can have an inbox on the CPA's domain | Possible, not the default. Needs drafting switched on for every CPA, which also gives Neeter send permission on the whole mailbox |
| Q2, R6 | Can the AI notice and signature be off? | The signature is a setting. The notice is "a customization to be added via the intermediate agent" | Not available until the agent exists |
| Q3 | Is there an interface to call? | **No. No traditional API is planned.** Agents over A2A | Our REST adapter cannot be used as it is. The adapter now also speaks A2A (`NEETER_TRANSPORT=a2a`), to the specification in `AGENT.md` |
| Q4, R5, R7 | Can we send a letter now, in our words? | "What we don't have is templating": no way to start a thread from given wording. Sending on a signal "through the agent" | Not available. This is the centre of the design |
| Q5, R13, R14 | How do replies reach us? | **"Why do you need to access replies?"** Attachments can be detected and downloaded; where they go is to be discussed | Not answered. `REPLY.md` explains why, and offers a design in which Neeter never reads mail at all (replies go to the firm's Tallyhound address) |
| Q6, R12, S5 | Which mail does it read? | Only declines and reschedules today. Permissions asked for: calendar read and write, inbox read, and draft and send when drafting is on | Inbox read is the whole inbox, not our threads. That has to be disclosed to each firm |
| Q7, W2, R1 | Who owns the sign-in app? | Tallyhound. "Neeter just needs valid tokens." Storing tokens is a feature Neeter must add | Matches our design. One catch: a Google or Microsoft refresh token only works with our app's secret, so Neeter cannot renew it. See `REPLY.md` |
| Q8, R20 | Two firms live on January 8? Sandbox by December 12? | "We need to refine the requirements more. The main problem is white labeling." Test accounts: yes, sharing one assistant address at first | No commitment to January |

## Everything else

| # | Topic | Answer | Status |
|---|---|---|---|
| R2, Q9 | One assistant per CPA, under a firm | No firm level today; white labelling would bring it. Neeter suggests CPAs share one assistant | Open. We need one per mailbox: a letter leaves from one person's address |
| R3 | Disconnect stops letters in 60 seconds | "We need to agree on a signal." Features can be stopped at run time | Possible; `remove` in the specification |
| R8 | Follow-ups on the same thread | Yes | Yes |
| R9 | Unsubscribe reported to us | Neeter keeps its own opt-out list and can share it | Our own link is in every letter and stays the rule. The layer's list is now honoured too (`opt_out` event) |
| R10 | Bounces within an hour | Neeter would email "a user" to ask for the right address | Not a report to us. The specification asks for a `bounce` event instead |
| R11, Q13 | Throttling per mailbox | Not today; "the agent in between" could. "What is the problem here?" | Tallyhound already paces letters itself (a daily limit per mailbox), so we do not depend on it |
| R15, Q11 | Never answers a client on its own | It replies only when written to at its own address | Fine if letters come from the CPA's address, not the assistant's |
| R16, R18 | Projects, tasks and their history from our server | To be provided by the intermediate agent | Not available today |
| R17 | Safe to repeat | "Need more details" | Answered in `REPLY.md`: the A2A `messageId` is the key |
| R19, Q10 | Neeter's own emails to the CPA off | Yes. Who the "registered user" is needs discussing | Open |
| N1 to N10 | Appointments | Mostly "Neeter can handle that"; follow-up after a no-show and our branding need the agent | After the pilot, as planned |
| S1, Q17 | US only | Yes, us-central1 | Yes |
| S2, Q18 | Staff location | Seattle and Phoenix | Yes |
| S3, Q19 | Data processing agreement | "Need to see the agreement" | We send ours |
| S4 | Subprocessor list | "Terms, Security and Privacy policies should include all needed" | Not a list. Ask again |
| S6, Q20 | SOC 2, penetration test, questionnaire | **No SOC 2 plan** ("too expensive with questionable value"). The other two not answered | A firm's insurer may refuse. Counsel and each pilot firm must be told before any mailbox is connected |
| S7 | Retention per firm | The user sets it; data is deleted when the account is | Yes |
| S8, Q21 | Separation, keys per customer | **No key per customer.** Asked what threat this prevents | Told in `REPLY.md`. Tallyhound's own data stays sealed per firm; only names go to Neeter |
| W1, W3 | White label, renamed assistant | "Should be included in white labelling" | Not built |
| W4 | Named only as our subprocessor | "Not sure I understand this" | Explained in `REPLY.md` |
| C1, Q22 | Price | To be defined | Open |
| C2 | No charge in the pilot | Not answered | Open |
| C3, C4, C5 | Notice of changes, support, exit plan | "Common practice", "we can discuss", "OK" | Needs putting in writing |
| Q16 | A link-only text reminder later | Yes | Noted; not for launch |

## What changed in Tallyhound because of these answers

- The adapter can speak A2A as well as REST (`NEETER_TRANSPORT`), with the same operations, the same fields and the same tests. `contract.json` has an `x-a2a` section that says exactly how each operation travels.
- The webhook takes an A2A delivery as well as a plain event, and never reads the agent's own words.
- The layer's own opt-out list is honoured: an `opt_out` event stops every letter to that address.
- The runbook starts from "the pilot runs without Neeter".

## What these answers mean for the firms and for counsel

- Connecting a mailbox to Neeter gives it read access to the **whole inbox** and, with drafting on, permission to send as the CPA. That is wider than "threads Tallyhound started", which is what our documents promised. No pilot firm's mailbox should be connected until counsel has seen this and the firm has agreed to it in writing.
- No SOC 2, no outside test named, no key per customer. Tallyhound sends Neeter only names (a client's name and email, a form's name, who issues it), and that rule is enforced in code (`checkNames`). The mailbox permission is the exposure, not what we send.
