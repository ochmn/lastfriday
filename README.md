# LastFriday

**Rehearse the handover before they leave.**

When someone leaves a company, their handover notes usually look complete. The gaps show up weeks later, when nobody is left to ask. LastFriday finds them while the person is still at their desk:

1. An AI **stand-in** does the departing employee's real recurring jobs, using only their handover notes.
2. Plain code compares its results with what the departing employee really did.
3. Each mismatch becomes one question to the departing employee.
4. The answer becomes a note edit that the departing employee approves, and the job runs again.

A job counts as **proven** only when the notes alone reproduce the departing employee's results in **two different months**. That second month catches the rushed answer that happens to fit last month and nothing else.

Built for the Zyrelyx Global AI Hackathon. The company, people and figures in the demo are made up.

## Try it in two minutes

Open **<https://lastfriday-five.vercel.app>**. No sign-in is needed.

1. Press **Rehearse Megan's handover**, then **Rehearse all jobs**. Two of six jobs pass. The stand-in makes 14 supplier payments where Megan made 15.
2. Under *Convert euro sales*, choose **A rushed answer**, send it and approve it. November now matches, and October fails.
3. Answer again with **Megan's full answer**. The new note replaces the rushed one, and both months match.
4. Answer the other two questions, and grant the one file that the successor's account cannot open.
5. At 6 of 6, download the handover. Then delete any line from the notes and run that job again to see what the line was worth.

## How it works

```mermaid
flowchart TB
  N[Handover notes<br/>append-only versions] --> S[Stand-in agent]
  S -- open file, calculate, submit --> G{{Gateway<br/>policy in code}}
  G -- only files that a note names<br/>and the account may read --> F[(Company files<br/>November, October)]
  G --> C[Checker<br/>plain code, no model]
  X[(Sealed real results)] --> C
  C -- kind of mismatch and counts --> Q[Question Writer agent]
  Q --> K{{Leak check}} --> L((Departing<br/>employee))
  L -- answer --> W[Scribe agent] --> E{{Edit guard}} --> L
  L -- approves edit --> N
  C -- blocked by access --> A[Access Broker agent] --> M((Manager))
  M -- read-only, expires --> G
```

| Part | What it does | What it cannot do |
| --- | --- | --- |
| **Stand-in** (tool-loop agent) | Opens files, calculates and submits rows, each citing note lines | Open a file that no note names, choose the month, or see the real result |
| **Checker** (code) | Compares rows with the sealed result | Pass on more than the kind of mismatch and the counts |
| **Question Writer** (agent) | Turns a mismatch into one question for the departing employee | Name a sealed record or amount: a leak check swaps the draft for a template |
| **Scribe** (agent) | Turns the answer into the smallest note edit | Add new numbers, name unknown files, touch another job's notes, or save without approval |
| **Access Broker** (agent) | Drafts a request when the successor's account is refused a file | Grant anything. Code fixes it to one file, read-only, for 1 to 14 days |

**Why the results can be trusted**

- **The seal is structural.** Only `src/lib/checker.ts` may import the real results, and a test fails if any other file does.
- **The gateway is the only door to the files.** The server fixes the job and the month. To open a file, the stand-in must cite a note line that contains that file's name, and the successor's account or a live grant must allow it.
- **Every row must be earned.** A row without a valid note line, or for a record the stand-in never opened, is refused. If it is not corrected, it counts as unsupported even when the amount is right.
- **Lucky guesses are shown.** When a job matches but the stand-in had to guess, the guess appears next to "Proven" and in the downloaded handover.
- **People decide.** Notes change only when the departing employee approves, and access only when the manager grants it. Every action, including refusals, is recorded, and the screen shows the latest 200.

## Models and tools

- **Model:** Claude Opus 5.6, either directly from Anthropic or through Vercel AI Gateway. `LASTFRIDAY_MODEL` changes it. With a direct Anthropic key, refusal fallbacks are on. Opus 5.6 requires 30-day data retention.
- **Agent loop:** `ToolLoopAgent` from the AI SDK, with three tools (`openFile`, `calculate`, `submitResult`). The other three agents make one structured-output call each.
- **No key?** The app runs a **rule-based simulator** through the same gateway, checker and guards, and labels it on the rehearsal screen and in the downloaded handover. It is there for tests and offline demos. It is not AI.
- **Storage:** Postgres through `DATABASE_URL`, or an embedded Postgres (PGlite) in `.data/` for local use.

## When things go wrong

| Situation | What happens |
| --- | --- |
| The stand-in reports that it is stuck | It is treated as a gap and becomes a question |
| A model reply is cut off, refused or ends without a result | The job shows "Stopped" and can be run again. The notes are not blamed for it |
| A result cites a wrong note line or record | It goes back to the model with the reason, at most twice |
| A tool call has the wrong format | The error goes back to the model, which can try again |
| The model times out or is unavailable | The job shows "Stopped" with a message and can be run again |
| The question draft names a sealed amount | A plain template is sent instead, and the log says so |
| The Scribe's edit breaks a rule twice | The departing employee's own words are proposed instead |
| Notes change during a run | The result is not used, and the job asks to be tested again |
| Every job is run again while drafted notes wait | Jobs with a draft, or with one being written, are left alone, so no answer is lost |
| Two people save notes at once | Versions are append-only, and the second save is applied on top of the first |
| A worker dies in the middle of a run | Its lease ends after five minutes, and its token stops it overwriting a newer run |
| Heavy use of a public demo | There are limits per attempt, per rehearsal, per visitor and per day (`DAILY_ATTEMPT_LIMIT`). Visitors are told apart by a hash of their IP address |

## Run it

You need Node 24 and pnpm.

```bash
pnpm install
cp .env.example .env.local   # optional: add ANTHROPIC_API_KEY or AI_GATEWAY_API_KEY
pnpm dev                     # http://localhost:3000
```

Without a key you get the simulator. To deploy, set `DATABASE_URL` and one model key on any Next.js host. Tables are created on first use.

```bash
pnpm test        # unit and full-loop tests on an in-memory Postgres
pnpm typecheck
pnpm lint
pnpm eval        # plays the whole demo with the real model; needs a key and costs money
```

The tests cover the whole loop to 6 of 6, rushed answers failing in the second month, the seal, refused files, expired grants, simultaneous edits, and the live agents' code driven by a scripted mock model. They check the wiring and the safety rules. How well the real model does is measured by `pnpm eval`.

**Result on December 30, 2026, with `claude-opus-5-6`:** two full loops, run side by side, both passed. In each one the first run found the four planted gaps and passed the other two jobs, both rushed answers matched November and failed October, and the full answers brought all six jobs to proven. Each loop took about 40 seconds, 20 job attempts and 101,000 stand-in tokens. Two loops show that it works. They do not measure how often it would fail.

## Where to look

| Path | Contents |
| --- | --- |
| `src/lib/engine.ts` | The rehearsal loop and every state change |
| `src/lib/gateway.ts` | The policy table, file access and the log |
| `src/lib/checker.ts` | Comparison with the sealed result, and the leak check |
| `src/lib/guards.ts` | Rules for note edits |
| `src/lib/agents/live.ts` | Prompts, tools and model settings |
| `src/lib/agents/simulated.ts` | The rule-based simulator |
| `src/lib/world/` | The made-up company: notes, files and sealed results |

## Limits

- The demo has one made-up company and six jobs. It does not yet connect to real accounting or HR systems.
- It works for recurring jobs that leave a record to compare with. It cannot test judgment, relationships or one-off work.
- Proven means that an AI could repeat the job from the notes in two past months. It does not guarantee that a person will, or that next month holds no surprise.
- There is no sign-in. Anyone with a rehearsal's link can open it, so do not put real data in it.

## Related work

Testing an AI's work against a departing employee's past results has been described before, for example in AiDOOS's ["renewal quote test"](https://aidoos.com/blog/ai-employee-offboarding-renewal-quote-test/). Other handover tools interview the departing employee or collect their documents. LastFriday's own contribution is the working loop: sealed results, a second month as a check, gaps turned into questions, and access limited by what the notes say.

## Credits

Built during the hackathon with help from Claude Code. The project was started with `create-next-app`. It uses Next.js, React, Tailwind CSS, Zod, node-postgres and Vitest (MIT); the AI SDK, PGlite and TypeScript (Apache-2.0); and the typefaces Schibsted Grotesk and Spline Sans Mono from Google Fonts (SIL Open Font License).
