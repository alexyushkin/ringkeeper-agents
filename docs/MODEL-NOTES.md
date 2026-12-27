# The notes about AI models

[models/notes.json](../models/notes.json) tells people which AI models are new or changed, what each is good and weak at, and for which kind of job. Every home reads it from GitHub and shows it on the page **AI models**. This guide is for whoever prepares a change, a person or an AI.

A change needs no new version. It goes through a pull request, a test checks the file, and the owner merges it. Homes read it at most twice a day, so it can take until the next day to arrive.

## Rules

1. **The notes only inform.** They can't change a model, a level, a limit or a setting, and no agent gets them. Don't write anything in them that is meant for an AI.
2. **Only what a page says.** Open the page and read it. Never write from memory. What you can't find is "not known", or is left out. Don't ask a paid AI about itself, and don't use anybody's keys.
3. **Every fact names its source**, with the link and the day you read it. `vendor`: the maker says so. `others`: somebody else tested it. A test the vendor ran itself is `vendor`, also when it sounds like proof.
4. **A good fit needs a test by others.** With only the vendor's word, a job is at most "could".
5. **Clients.** "clients" is only true if the page says that nothing is used for training, or that it can be switched off, and also how long the data is kept. What isn't stated counts as no. The app's own rules in [data-use.ts](../home/src/shared/data-use.ts), [models.ts](../home/src/shared/models.ts) and [vendors.ts](../home/src/shared/vendors.ts) always win: Mistral, MiniMax and Gemini's free key never work for clients.
6. **If a model may not work for clients in any way**, its advice says "Not for client work".
7. **No winner.** Say what a model is for, not that it is the best one. Name a test by its name, with the effort it was run at.
8. **Plain words**, short sentences, no long dashes. No text taken over from a page: say it in your own words.
9. **When you check a note again**, open all its sources and set their days to today. After 60 days the page says that a note may be out of date. It goes by the oldest source.

## The format

The file is `{"format": 1, "notes": [ ... ]}`. A note that doesn't fit is left out, and the others are still shown.

| Field | What goes in |
|---|---|
| `id` | A short name, only for this file: small letters, digits, dots and dashes. It stays the same for good. For Claude it is the full name of the version, such as `claude-sonnet-5-6`: the home finds the note by it |
| `vendor`, `model` | As people know them, up to 60 characters |
| `ways` | How you get it, 1 to 5. `by`: `plan`, `key`, `OpenRouter` or `computer`. `ai`: the AI's name in this app, such as `Claude`, `Codex`, `OpenAI` or `Ollama`. `id`: the model's name there, exactly |
| `ways[].data` | `training`: `no`, `yes`, `can be switched off` or `not known`. `kept`: how long, or `not known`. `clients`: true or false. `from`: may be left out if neither is known |
| `app` | Whether this app can use it: `yes`, `no` or `not known`. It only counts for Codex, OpenRouter and Ollama. For the others the app looks in its own tables |
| `happened` | Up to 6. `what`: `new`, `price`, `ending` (it is being shut down) or `data` (its data rules changed). `day`: when it happened or will happen. `text`: one sentence. Leave it empty if no day is known |
| `price` | US dollars for a million tokens, `in` and `out`, and `more` for what else counts. Leave it out if it isn't known |
| `size` | How many tokens go `in` and come `out` at most |
| `can` | `tools`, `shape` (an answer in a fixed form) and `pictures` (looking at them): `yes`, `no` or `not known`. `efforts`: how hard it can think, in words |
| `good`, `weak` | Up to 3 each, up to 160 characters |
| `jobs` | All seven: `lead` (leading a team), `web` (finding and reading web pages), `screen` (screening many documents), `write`, `check` (checking results), `long` (long documents), `pictures`. `fit`: `good`, `could`, `no` or `not known`. `why`: one line |
| `advice` | One or two short sentences, up to 200 characters |
| `sources` | Up to 20, each with a short name that `from` uses. Only https links |

Two things follow from `happened`:

- A model is new for 60 days after `new`.
- Somebody sees one line on the first page if a model their agents use has an `ending` or `data`, or if a `new` model comes from an AI they have. So use these only for what really matters.

A new field can be added at any time, because a home leaves out what it doesn't know. If the meaning of a field changes, or a new word is needed where only certain words are allowed, `format` becomes 2. Older homes then keep the notes they have and ask for an update, so this waits until most homes can read it.

## Pages to read

| Vendor | Models and prices | What happens to the data |
|---|---|---|
| Anthropic | [Models](https://platform.claude.com/docs/en/models/overview), [news](https://platform.claude.com/docs/en/release-notes/overview), [being shut down](https://platform.claude.com/docs/en/about-claude/model-deprecations), [in Claude Code](https://code.claude.com/docs/en/model-config) | [Data usage](https://code.claude.com/docs/en/data-usage) |
| OpenAI | [Models](https://developers.openai.com/api/docs/models), [prices](https://developers.openai.com/api/docs/pricing), [being shut down](https://developers.openai.com/api/docs/deprecations), [in Codex](https://learn.chatgpt.com/docs/models) | [With a key](https://developers.openai.com/api/docs/guides/your-data), [with a plan](https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance) |
| xAI | [Models](https://docs.grok.com/developers/models), [prices](https://docs.grok.com/developers/pricing) | [Security](https://docs.grok.com/developers/faq/security) |
| Groq | [Models](https://console.groq.com/docs/models), [being shut down](https://console.groq.com/docs/deprecations) | [Your data](https://console.groq.com/docs/your-data), [terms](https://console.groq.com/docs/legal/services-agreement) |
| Mistral | [Models](https://docs.mistral.ai/models) | [Training](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training) |
| MiniMax | [Models](https://platform.minimax.io/docs/guides/text-models-matrix), [prices](https://platform.minimax.io/docs/guides/pricing-paygo) | [Terms](https://platform.minimax.io/protocol/terms-of-service) |
| Others, through OpenRouter | The model's page on [openrouter.ai/models](https://openrouter.ai/models), and the maker's own page | The rules of the provider that runs it |

Tests by others: [Artificial Analysis](https://artificialanalysis.ai/leaderboards/models) with its pages for [office tasks](https://artificialanalysis.ai/evaluations/gdpval-aa) and [made-up facts](https://artificialanalysis.ai/evaluations/omniscience), [Arena](https://arena.ai/leaderboard), [Vectara](https://github.com/vectara/hallucination-leaderboard) for summaries. Take a number only if the page names exactly this model, and not one with a similar name.

## One whole note

Made up, with every field:

```json
{
  "id": "made-up-2",
  "vendor": "Made Up",
  "model": "Made Up 2",
  "ways": [
    {"by": "OpenRouter", "ai": "OpenRouter", "id": "made-up/made-up-2", "data": {"training": "not known", "kept": "not known", "clients": false}}
  ],
  "app": "not known",
  "happened": [
    {"what": "new", "day": "2026-12-01", "text": "Came out on December 1, 2026.", "from": ["news"]}
  ],
  "price": {"in": 0.3, "out": 1.2, "more": "Above 200,000 tokens in: $0.60 in and $2.40 out.", "from": ["page"]},
  "size": {"in": 1000000, "out": 64000, "from": ["page"]},
  "can": {"tools": "yes", "shape": "yes", "pictures": "not known", "efforts": "low, medium, high", "from": ["page"]},
  "good": [{"text": "Made for sorting many documents.", "from": ["news"]}],
  "weak": [{"text": "12 of 100 of its summaries had something made up.", "from": ["test"]}],
  "jobs": {
    "lead": {"fit": "not known", "why": "No test of this was found."},
    "web": {"fit": "could", "why": "It can use tools. No test of this was found.", "from": ["page"]},
    "screen": {"fit": "could", "why": "Made for this, but it makes some things up.", "from": ["news", "test"]},
    "write": {"fit": "not known", "why": "No test of this was found."},
    "check": {"fit": "no", "why": "It makes up too much to check others.", "from": ["test"]},
    "long": {"fit": "could", "why": "Takes a million tokens at once.", "from": ["page"]},
    "pictures": {"fit": "not known", "why": "Its page says nothing about pictures."}
  },
  "advice": "Worth a try for screening public documents. Not for client work.",
  "sources": {
    "page": {"url": "https://example.com/models/made-up-2", "by": "vendor", "day": "2026-12-20"},
    "news": {"url": "https://example.com/news/made-up-2", "by": "vendor", "day": "2026-12-20"},
    "test": {"url": "https://example.org/tests/summaries", "by": "others", "day": "2026-12-20"}
  }
}
```

## Check it

```
cd home
npm ci
node --test test/model-notes.test.ts
```

It says for each note what doesn't fit. The same test runs on every pull request.
