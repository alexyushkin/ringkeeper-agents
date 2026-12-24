# Decisions and open questions

The reasons are in [STEP-0.md](STEP-0.md). Decisions the owner made before the start are in [SPEC.md](SPEC.md), under "Decisions already made".

## Decided by the owner

On December 24, 2026 the owner approved step 0 with its suggestions, and M1 with fake AIs only: no Cloudflare account and no real AI yet.

- Claude on a plan is for the owner's own testing. Before a public launch, Anthropic is asked for a written answer.
- Google content is locked with a daily key that is destroyed on day 30.
- Two small changes to Connect come before M3, in Connect's own repo: a connection locked to one client, and approvals answered by the home.
- Updates: a nearly empty copy in the user's GitHub that fetches the newest home, started by a private build link, if M1 shows the link works on the free plan.
- Helpers keep a quiet connection open as a signal only. Everything that matters goes through ordinary requests that are answered and stored.
- A job's hand-over number goes up each time it is handed out. A save with an old number is refused.
- Progress is saved per finished item.
- An outside change is saved as started in the home before it runs. If the answer is lost, it's locked for every helper until it's checked.
- The AI gets no command line and reads only its job folder.
- The helper is its own small app, not part of Connect.
- AI order: Claude and Codex, then OpenRouter, then Ollama.
- Shared types and rules live inside the home's folder, because the deploy button sees only that folder.

## Chosen while building M1

- **One AI call per result.** Each call gets the request, what's done and what to do next. That makes every result a safe stopping point for any AI, but costs more AI use than one long conversation. Look at this again with real AIs.
- **"Any AI" is the default for a member.** The laptop switch only works on a laptop with a different AI if the member isn't tied to one. A member set to one AI waits for a computer that has it, because a backup may only step in when the main AI is out of capacity.
- **A silent helper keeps its job for 5 minutes**, and after that until another helper takes it.
- **The home puts a job's result together from what was saved**, not from what the AI says it did.
- **Three failures in a row with nothing saved** stop the run and tell the user.
- **Cloudflare's `exports` setting** instead of the older `migrations` the Board uses. Cloudflare recommends it for new projects, and a project can't go back from it.
- **Node's own test tool**, and no other packages in the finished home or helper.
- **A guard program** stops the AI if its helper is killed, so it doesn't go on using a plan.
- **Each job gets its own folder on the helper**, removed when the job is over, so nothing of one team is left for the next. The tables for teams, notes, files, memory and skills are in [TABLES.md](TABLES.md).

## Open

- A job's folder is empty, but it isn't a locked room: a program could look outside it. The practice AIs don't. Before a real AI runs, its own program must be set to read only that folder and use no command line, and that must be tested on Claude and on Codex.
- For M2: the home leaves the maker's name and AI out of a checker's job, but the work's own text could still give them away, such as "I checked this on Claude". Decide whether code looks for that before the checker gets it.
- For M4: a lesson drawn from Gmail, Drive or other Google Workspace content may fall under Google's 30 day limit, even after the user accepts it. Check Google's rules before building it.
- The helper keeps its key in a file only the user's account can read. Use the system's own key storage when the installer comes (M5).
- One AI and one job at a time per helper. More comes in M2.
- A stopped helper keeps its job for up to 5 minutes. It could hand the job back when stopped on purpose.

## To check in M1

- Computing time per request on Cloudflare, at the front door and in the storage.
- Rows written and awake time for a real run, against the estimates.
- Whether private build links work on the free plan.
- Whether restoring to an earlier point works on the free plan.
- Whether the AI can be kept out of Connect's data folder, on Claude and on Codex.

These need the owner's Cloudflare account or real AIs, so they are still open. On Cloudflare's own simulator, a whole run of 10 results with a laptop switch wrote about 90 rows, against 100,000 a day on the free plan. Computing time can't be judged on the simulator.
