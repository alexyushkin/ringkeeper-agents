# Step 0 report

December 24, 2026. Nothing has been built. This answers the twelve questions in [SPEC.md](SPEC.md).

Read from fresh copies: Ringkeeper Board at `042d0f8`, Ringkeeper Connect at `724613e`, Ringkeeper at `194c2c4`. Limits and terms were read on official pages the same day. Anything marked **estimate** is arithmetic, not a measurement.

**Short answer:** it fits Cloudflare's free plan, if helpers keep a quiet connection open instead of asking every few seconds. Three things need a decision: Anthropic's terms don't clearly cover a public app that starts Claude Code, some approvals can't come from a phone until Connect gets a small change, and Google content stays in Cloudflare's 30 day recovery history after we delete it.

## 1. The two parts and the tables

```
 Phone / computer browser
        |  sign in, ask, approve
        v
 +---------------------------------------------+
 | THE HOME (your Cloudflare account)          |
 | teams, jobs, progress, results, approvals,  |
 | action log. Never runs a plan's AI.         |
 +---------------------------------------------+
     ^  "there's work" signal     ^
     |  jobs out, progress in     |
     v                            v
 +------------------+     +------------------+
 | HELPER, laptop A |     | HELPER, laptop B |
 | checks access    |     | checks access    |
 |  |-> Claude      |     |  |-> Codex       |
 |  |-> Connect     |     |  |-> Connect     |
 +------------------+     +------------------+
```

The helper sits between the AI and the user's tools. The AI only ever sees the tools the helper hands it.

Fourteen tables in total, and M1 needs nine of them (marked *).

| Table | Holds |
|---|---|
| settings * | Version, name, notification address |
| helpers * | Each computer, its hashed key or one-time pairing code, which AIs it has, which Connect client each team uses there |
| teams * | Name, the one client it works for, default limits |
| agents * | One row per version of each member: instructions, main AI, backup AI, allowed connections |
| runs * | One request: goal, limits set at the start, what has been used, status |
| tasks * | One job: what it waits for, member version, which helper holds it, its hand-over number |
| progress * | What was saved after each step |
| results * | Every version, its sources, and the reviewer's verdict and reasons |
| messages | The conversation with the lead, and questions to the user |
| actions | One row per outside change: exact details, approval, whether it ran. This is both the approval and the action log |
| events * | Who did what, where and on which AI. Also the queue of phone notifications |
| files | Files a job needs, up to 5 MB each |
| schedules (M4) | When a team runs by itself |
| memory (M4) | What a team remembers |

The two above your guess of twelve are schedules and memory. Both have their own life: a schedule exists when nothing is running, and memory outlasts every run and has its own deletion dates.

**Hand-over number.** Each time a job moves to another helper its number goes up by one, and every save must carry the current number. A helper that comes back late has an old number and is refused. The Board has no such number: it recognises a piece of work by its step.

**Progress is saved per item.** For "10 researched results", each finished item is its own saved entry. That is what lets laptop B start at the 5th.

## 2. What to copy, rewrite and leave

| From | Copy and adapt | Rewrite | Leave |
|---|---|---|---|
| Board | Logic over plain SQL (the pattern in `core.ts`), the status table and its check, stored notifications, sign-in, approval matching in `grants.ts`, result versions, file checks | `worker.py` in TypeScript. It works only Claude, has no connections, and saves only between steps, so it's a good start but not almost the helper | Debate rules, seats, chat connectors, the separate sign-in storage, team roles |
| Connect | The exact-details hash and secret masking in `board.ts`, read or change detection in `guard.ts`, the never list, the plain "blocked" answers | A small client that talks to Connect | OAuth, starting connections, the catalog: Connect keeps doing those |
| Ringkeeper | Card number checks in `sensitive.py`, reading limits and sign-in errors in `claude_failures.py`, the Codex event handling | The lead's give-out, stop, resume loop. Schedules and team files in M4 | The database layer, the desktop and server app |

Everything you listed is where you said, except one: schedules are at `src/ringkeeper/schedules.py`, not `services/schedules.py`.

## 3. Cloudflare's free limits against a real day

The day: 3 teams, 50 jobs, 2 helpers on all day, one phone open. The last two columns are **estimates**.

| Free limit per day | Allowed | Asking every 5 seconds | Open connection |
|---|---|---|---|
| Requests | 100,000 | about 38,000 | about 3,500 |
| Time the storage is awake | 13,000 units | about 11,000 (85%) | up to 4,500 (34%) |
| Rows written | 100,000 | about 16,000 or more | about 16,000 |
| Rows read | 5 million | not worked out | about 700,000 |
| Computing time per request | 10 ms | same | same |

**Use an open connection, as a doorbell only.** The home says "there's work" over it. Everything that matters goes through ordinary requests that are answered and stored. Quiet connections [cost no awake time](https://developers.cloudflare.com/durable-objects/best-practices/websockets/). If the connection drops, the helper asks once a minute until it's back.

**What breaks first:**

- Asking every few seconds: awake time, because the storage never gets to sleep.
- With the open connection: rows written, if progress is saved too often. So helpers save after meaningful steps, not after every line the AI writes.

Things to know:

- **The limits are for the whole Cloudflare account.** Your Board uses the same allowance.
- **At a daily limit the home may stop until midnight UTC.** Cloudflare says storage that hit its row limits [can't start until the reset](https://developers.cloudflare.com/durable-objects/platform/pricing/). Helpers then keep their work and post it afterwards.
- **Scheduled wake-ups are fine.** Each storage object has one timer, and we set it for whatever is due next.
- **The 10 ms limit is per request at the front door.** The Board's log shows storage work of 31 to 51 ms going through. Cloudflare's pages don't state a free plan figure for storage, so M1 measures it.
- **Storage:** 5 GB per account. Cloudflare's page gives both 1 GB and 10 GB per home, so plan for 1 GB.

**No paid plan needed.** M1 has to confirm that with real measurements.

Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [storage pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [storage limits](https://developers.cloudflare.com/durable-objects/platform/limits/).

## 4. Updates, export and moving

**The problem.** The deploy button [clones the code](https://developers.cloudflare.com/workers/platform/deploy-buttons/) into the user's GitHub. Cloudflare documents no way for that copy to get later versions.

**Recommendation.** Keep the copy almost empty: it fetches the newest released home each time it's built. The home shows "Version 1.4 is ready" with an **Update** button, which asks Cloudflare to build again through a [private build link](https://developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks/).

- The user makes that link once in Cloudflare and pastes it into the home, about a minute's work. After that, updates are one click.
- The link can only start a build. It can't read or change anything else.
- Cloudflare doesn't say if these links work on the free plan. M1 tests it. The fallback is a "Run update" button on the user's GitHub page.

**Data is kept.** Cloudflare can also restore the storage to any point in the last 30 days. Its page doesn't say whether that includes the free plan, so M1 checks. Don't copy whole tables before an update as the Board does: on a full home the copies could use up the day's written rows.

**Export and move.** One file with teams, progress, results, history and files. No keys, pairings or sign-ins. Schedules arrive paused. A large home may need more than one day to import, because of the daily row limit, so import must be able to stop and carry on.

**Folder layout.** The button only sees one folder, and that folder must be complete by itself. So the shared types and rules live inside the home's folder and the helper uses them from there.

## 5. Reaching Connect, and locking a team to one client

Connect listens on this computer only and writes its address and local key to a file in its data folder. The helper reads that and signs in as another app on the computer.

**This works without changing Connect:**

1. The user picks the Connect client for a team, on that computer. The helper stores the choice.
2. The helper adds the client to every call itself.
3. The AI never sees Connect. It gets only the tools its member was given, with no client field at all. If it adds one, the call is refused.

**Two risks:**

- **Connect's local key opens every client.** An AI that can read any file or run commands could find it and go around the helper. So the AI gets no command line, and can read only its job folder. This must be tested on Claude and on Codex before M3.
- **Connect finds clients by name or by an id made from the name.** Its permanent ids aren't shown to apps, and a copy to a new computer makes new ones. So the choice is confirmed once on each computer.

**Small Connect change A (described, not made).** Let an app open a connection locked to one client by its permanent id. Connect then lists only that client's tools, says which ones only read, and refuses everything else. Today its tool search leaves out the read-only mark, so the helper would have to guess from names.

Connect is for Windows and Mac. A helper on a Linux cloud computer has no Connect, so its teams can only do work that needs no connections.

## 6. Approvals, with Connect and the Board

The home asks before any change. What Connect then does depends on that client's setting:

| Client's setting in Connect | What happens today | Asked twice? |
|---|---|---|
| Free | The home asks. Connect runs it | No |
| Ask before deleting (the default) | The home asks. For deletes, Connect also asks on that computer's screen | Deletes only |
| Look only | Refused | No |
| Only what I approve on my board | Connect asks the Board | Would be, so the home doesn't ask: it says "Waiting for your approval on your Board" and links there |

**Yes, the home and the Board can live side by side.** But two kinds of approval can't come from a phone yet: deletes on default clients, and Google's own question before it sends or shares. Both appear in a window on the helper's computer, and count as No after about 2 minutes.

**Small Connect change B (described, not made).** For calls from a helper, Connect asks the home instead of the Board or its own window. The home can answer the same question Connect already sends the Board. Then every approval is one tap on the phone. Before relying on this for Google, check that Google's rules allow its question to be answered on another screen.

**So nothing runs twice**, the action log goes: asked, approved, *started*, done or failed. "Started" is saved in the home before the call. If a helper dies there, the action becomes "may have gone through" and is locked for every helper. A read-only check settles it, or the user presses "It happened" or "It didn't".

## 7. Its own app, or part of Connect?

**Its own small app.** It has to run on a server where there is no Connect, it updates at a different pace, and a fault in it shouldn't take down every AI app's connections. For M1 it's one command. For M5 it can reuse Connect's installer setup, and Connect could later offer to install it.

## 8. Current terms

This is my reading, not legal advice.

| | On your own computer | On an always-on server |
|---|---|---|
| Claude, your plan | **Not clearly settled** | Same doubt, stronger |
| Codex, your ChatGPT plan | Documented for your own use. Another app starting it isn't mentioned | OpenAI recommends an API key for automation |
| API key | Allowed | Allowed |
| Local model (Ollama) | The program is MIT. Each model has its own license | Same |

**Claude.** [Anthropic's page](https://code.claude.com/docs/en/legal-and-compliance) pulls both ways:

- For: its rules don't stop a user "signing in to the unmodified Claude Code binary with their own Claude subscription". Our rule of never touching the sign-in matches its ban on collecting or storing it.
- Against: "preinstalling or running Claude Code in your products or services" needs its Commercial Terms. The page doesn't say whether starting a copy the user installed counts. Plan limits also assume "ordinary, individual usage", which isn't defined.
- [Running Claude Code from a script](https://code.claude.com/docs/en/headless) is a documented feature, and on a plan it uses the plan's own limits.

I'd use it for your own testing, and **get a written answer from Anthropic before a public launch**. The Board's worker raises the same question.

**Codex.** `codex exec` [uses the saved sign-in](https://learn.chatgpt.com/docs/non-interactive-mode), and OpenAI calls API keys the right default for automation. OpenAI also has [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source) for open-source apps, including on a user's own server. That's the clearest permission of all, but the app then holds the sign-in, which your rules forbid. I'd keep your rule.

**Local model.** [Ollama](https://docs.ollama.com/api/openai-compatibility) supports tools. It advises at least 64k of context for agent work, which needs a strong computer.

## 9. Which AIs, in what order

1. **Claude and Codex on your plans**, in M1.
2. **OpenRouter** for the API key option. One key reaches many models, a new key [can carry a spending limit](https://openrouter.ai/docs/guides/overview/auth/oauth), and the user can create it by signing in.
3. **Ollama** for the local model.

OpenRouter and Ollama accept the same style of request, so one piece of code should cover both. I'd build it in M2, when the backup AI arrives, and keep "works with no helper online" in M5.

For servers, suggest an API key or a local model by default. If you're on Claude Max, note that it now includes [monthly API credits](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans).

## 10. A new laptop, step by step

1. Install the helper.
2. In the home, press **Add a computer**, and type the code it shows into the helper. It works once and expires after 10 minutes.
3. Install the AI's own program and sign in to it. The helper checks and says what's missing.
4. Install Connect if the teams use connections. If the old laptop still works, use Connect's password-locked copy file. **If it's dead and there's no copy, every connection must be signed in again.**
5. Confirm which Connect client each team uses here.
6. In the home, press **Remove** on the old laptop. Its unfinished jobs move at once. Otherwise they move after about 5 minutes of silence.

Files a job needs are saved in the home with its progress. A file the AI made but hadn't saved yet is lost with the laptop, and the job redoes that one step. Files over 5 MB stay on the laptop, and the home says so before the job starts.

## 11. Sketches

Main page, phone:

```
+-----------------------------+
| Ringkeeper Agents        (o)|
|-----------------------------|
| NEEDS YOU (1)               |
| Harbor Bakery: update the   |
| opening hours on the website|
| [ See details ]             |
|-----------------------------|
| WORKING NOW                 |
| Lead research    4 of 10    |
| Mia, on Laptop A, Claude    |
|-----------------------------|
| TEAMS                       |
| Lead research      working  |
| Competitor watch   waiting  |
|   for Laptop A (offline)    |
| [ + New team ]              |
|-----------------------------|
| Home   Teams   Computers    |
+-----------------------------+
```

Main page, wide:

```
+----------+-----------------------------+----------------------+
| Home     | NEEDS YOU (1)               | COMPUTERS            |
| Teams    | Harbor Bakery: update hours | Laptop A   offline   |
| Results  | [Approve] [Decline]         |   since 14:05        |
| Computers| exact change shown here     | Laptop B   working   |
| Settings |-----------------------------|   Codex              |
|          | WORKING NOW                 |----------------------|
|          | Lead research  4 of 10      | TODAY                |
|          | Competitor watch  waiting   | 12 jobs, cost unknown|
+----------+-----------------------------+----------------------+
```

Team page, phone:

```
+-----------------------------+
| < Lead research      [Stop] |
| For: Harbor Bakery          |
|-----------------------------|
| You: Find 10 suppliers      |
| Lead: I've split this into  |
| 10. 4 are done.             |
|-----------------------------|
| JOBS                        |
| ok  1-4  Mia, Laptop A,     |
|          Claude             |
| ..  5    Mia, Laptop B,     |
|          Codex              |
| <-  2    sent back: no      |
|          source for price   |
|-----------------------------|
| Limits: 5 of 20 jobs, 18 min|
| [ Message the lead...     ] |
+-----------------------------+
```

Team page, wide:

```
+----------------------+--------------------+-------------------+
| CHAT WITH THE LEAD   | JOBS               | RESULT 2          |
| You: Find 10...      | 1 done    Mia      | Version 2         |
| Lead: 4 are done     | 2 sent back        | Link, read Dec 24 |
|                      | 5 working Laptop B | Price: checked    |
|                      | 6-10 to do         | Size: assumed     |
| [ Message... ]       | Members and limits | Version 1: why    |
|                      |                    | it was sent back  |
+----------------------+--------------------+-------------------+
```

## 12. What I'd change in the prompt

1. **Google content outlives our delete.** Cloudflare's recovery history keeps 30 days of old data, and I found no way to clear it. Content deleted on day 30 could be restored until about day 60. To meet your test 15 strictly, I'd lock Google content with a daily key kept outside that history, and destroy the key on day 30. The Board's own notes read the 30 day limit as covering information *derived* from Workspace, so you could also accept the gap.
2. **"Switched off for good" can't be seen at once.** A dead laptop looks like a sleeping one. Work moves after about 5 minutes, or at once when you press Remove.
3. **"Approve from my phone" needs Connect change B** for deletes on default clients and for Google's sends. The final test passes without it only if its live change is another kind.
4. **A lost connection can't always be checked.** Some services give no way to see if a change happened, so sometimes only a person can settle it.
5. **Cost limits won't work on plans.** Neither plan reports a cost per job, so those runs are limited by jobs and minutes, and cost shows as unknown.
6. **"One click" updates need one setup step first** (question 4).
7. **TypeScript for both: I agree.** The shared rules matter more than reusing the Python.
