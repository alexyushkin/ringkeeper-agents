# Decisions and open questions

The reasons are in [STEP-0.md](STEP-0.md). Decisions the owner made before the start are in [SPEC.md](SPEC.md), under "Decisions already made".

## Waiting for the owner

Nothing here is decided yet.

| # | Question | Suggested |
|---|---|---|
| 1 | May M1 start? | Yes, with fake AIs first |
| 2 | Claude on a plan: build it now, and ask Anthropic for a written answer before a public launch? | Yes |
| 3 | Google content: lock it with a daily key that is destroyed on day 30, or accept that Cloudflare's recovery history keeps it up to 30 days longer? | The daily key |
| 4 | Two small Connect changes, made later in Connect's own repo: a connection locked to one client, and approvals answered by the home | Yes, before M3 |
| 5 | Updates: a nearly empty copy in the user's GitHub that fetches the newest home, started by a private build link | Yes, if M1 shows the link works on the free plan |

## Proposed in step 0, in effect once it is approved

- Helpers keep a quiet connection open as a signal only. Everything that matters goes through ordinary requests that are answered and stored.
- A job's hand-over number goes up each time it moves to another helper. A save with an old number is refused.
- Progress is saved per finished item.
- An outside change is saved as started in the home before it runs. If the answer is lost, it's locked for every helper until it's checked.
- The AI gets no command line and reads only its job folder.
- The helper is its own small app, not part of Connect.
- AI order: Claude and Codex, then OpenRouter, then Ollama.
- Shared types and rules live inside the home's folder, because the deploy button sees only that folder.

## To check in M1

- Computing time per request on Cloudflare, at the front door and in the storage.
- Rows written and awake time for a real run, against the estimates.
- Whether private build links work on the free plan.
- Whether restoring to an earlier point works on the free plan.
- Whether the AI can be kept out of Connect's data folder, on Claude and on Codex.
