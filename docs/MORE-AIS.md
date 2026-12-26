# More AIs: the report from before building

Written on December 25, 2026, from each vendor's own pages as they were that day. It shows why things were chosen. Prices and terms change, so look at a vendor's own page before you rely on a number here.

**What became of it:** the owner agreed to points 1, 2, 4, 5 and 6, and they were built from version 0.1.7 on. Keys for OpenAI, Grok, Groq and Mistral came along later, and the US address of MiniMax was left out. Grok's own program stays out until it can be locked to one folder on Windows. What is there now is in [GUIDE.md](GUIDE.md), and the reasons are in [DECISIONS.md](DECISIONS.md).

## In short

| AI | Can it do client work? | What it costs you | My suggestion |
|---|---|---|---|
| OpenRouter, which is built already | Yes, with providers that neither train on nor keep what they get | $0 with one free model, or $5.80 once | Test it for real first |
| MiniMax, international, with a plan or pay-as-you-go key | No. Its terms allow using content to improve its services, and I found no way to opt out | A plan, or pay as you go | Only for practice and your own projects |
| MiniMax, US address, pay-as-you-go only | Yes. By default nothing is kept, and it is processed only in the US | About 50% more than the international one | The one to use for clients |
| Gemini with a free key | No. It trains on it, and people may read it | $0 | Only for practice and your own projects |
| Gemini with a paid key | Only if you accept that Google keeps it for 55 days. It doesn't train on it | From [$0.10 per million tokens](https://aistudio.google.com/docs/pricing) in, prepaid from $5 | Off until you allow it for a client |
| Grok through its own program | Not on Windows yet, because it can't be locked to one folder there | Your plan | Wait, or use Grok with a key |
| Pictures with Codex | Yes, like Codex now | Uses your plan 3 to 5 times faster | Build it |
| Pictures through OpenRouter | Yes, with two models that keep nothing | $0.015 to $0.03 each | Build it after Codex |

## 1. OpenRouter for real

- **Our rule stays:** only providers that neither train on nor keep what they get. OpenRouter calls this [data collection "deny"](https://openrouter.ai/docs/guides/routing/provider-selection) and [zero data retention](https://openrouter.ai/docs/guides/features/zdr). One more switch is needed: without it, zero retention still allows providers that keep some of it for safety checks.
- **The rule excludes nearly all free models.** Of the 14 free ones, only two are on [the list of those that keep nothing](https://openrouter.ai/api/v1/endpoints/zdr), and only [GLM 5.3 (free)](https://openrouter.ai/z-ai/glm-5.3:free) can also answer in the form the app needs. The free models of NVIDIA train on and keep what they get.
- **The cheapest way is $0**, with that one model: [20 questions a minute and 50 a day](https://openrouter.ai/docs/api_reference/limits). Free models come and go, so this can stop working any day.
- **The cheapest way that lasts is $5.80 once:** [at least $5 of credit, and a fee of at least $0.80](https://openrouter.ai/docs/faq). Small paid models that keep nothing start at a few cents per million tokens, so a test costs less than a cent.
- A key can have [a spending limit by day, week or month](https://openrouter.ai/docs/guides/overview/auth/management-api-keys), and each answer [says what it cost](https://openrouter.ai/docs/cookbook/administration/usage-accounting).

## 2. One connector for services in the OpenAI format

One piece of code, and a fixed list of choices. The address belongs to the choice and can't be typed, so a key can't go anywhere else.

| Choice | Address | Trains on it? | Keeps it? |
|---|---|---|---|
| MiniMax, international | `api.minimax.io` | [Its terms allow it](https://platform.minimax.io/protocol/terms-of-service) | Not stated clearly |
| MiniMax, US | `api-us.minimax.io` | No | [No, by default](https://platform.minimax.io/docs/guides/text-models-matrix) |
| Gemini, free key | `generativelanguage.googleapis.com` | [Yes, and people may read it](https://aistudio.google.com/docs/terms) | Yes |
| Gemini, paid key | the same | No | [55 days](https://aistudio.google.com/docs/usage-policies) |
| Later: Groq | `api.groq.com` | [No](https://console.groq.com/docs/your-data) | Not by default |
| Later: xAI | `api.grok.com` | [No](https://docs.x.ai/developers/faq/security) | 30 days |
| Later: Mistral | `api.mistral.ai` | [The free one may](https://help.mistral.ai/en/articles/347617-do-you-use-my-user-data-to-train-your-artificial-intelligence-models) | Look again before adding |
| Later: Kimi | `api.moonshot.ai` | [It may](https://platform.kimi.ai/docs/agreement/modeluse) | Look again before adding |
| Later: DeepSeek | `api.deepseek.com` | [Yes, in China](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html) | Yes |

- **MiniMax has two kinds of keys, and they can't be swapped.** The plan is ["for individual, interactive developer use"](https://platform.minimax.io/docs/m-plan/faq). A team that starts by itself on a schedule may not fit that, so I'd use the plan key only for work you start yourself.
- MiniMax doesn't promise [answers in a fixed form](https://platform.minimax.io/docs/api-reference/text-openai-api). The app checks each answer anyway and asks once more, which can cost a second question.
- Gemini: apps for people in the EU, Switzerland and the UK [must use a paid key](https://aistudio.google.com/docs/terms).

## 3. Grok through its own program

- There is an official program, [Grok Build](https://docs.x.ai/build/overview), which you sign in to yourself. It can [run without a window](https://docs.x.ai/build/cli/headless-scripting).
- **Which plans work:** Free with small limits, Plus, Premium, Super and Ultra, and the older SuperGrok and X Premium+, by [xAI's price page](https://docs.x.ai/x-subscription/pricing). It doesn't mention SuperGrok Lite or the plain X Premium.
- **The lock is the problem.** Its [lock to a folder](https://docs.x.ai/build/features/sandbox) is off by default and exists only for Mac and Linux. On Windows it warns and goes on without one. Our rule is that an AI reads and writes only its job folder, so Grok can't work on your Windows computer this way.
- It also loads rule files it finds by itself and saves its chats to disk, and I found no switch for either.
- I couldn't open xAI's legal terms, because the site refuses automated reading. Please read [these](https://x.ai/legal/terms-of-service) and [these](https://x.ai/legal/x-subscription-terms-of-service) before we use a plan.
- **My suggestion:** leave the program out for now, and look at it again when it has a lock on Windows. Until then Grok can be used with a key, through point 2.

## 4. Pictures as a result

- **Codex can make pictures** on your plan, [but not on the free one](https://learn.chatgpt.com/docs/image-generation). They use up your limits 3 to 5 times faster than other questions, and the page would say so before and after.
- It saves them in its own folder, so the helper would copy each one into the job. That it works without a window is what its source code says. Its documentation doesn't mention it, and there is [an open problem on Windows](https://github.com/openai/codex/issues/49214). So this is the first thing to try for real.
- The pictures are yours, and carry [a hidden mark that an AI made them](https://help.openai.com/en/articles/8912793-c2pa-chatgpt-images).
- **Through OpenRouter:** two models from Krea are on the list of those that keep nothing, at $0.015 and $0.03 a picture. There are no free ones. For pictures, ["deny" alone only means no training](https://openrouter.ai/docs/guides/overview/multimodal/image-generation), so the app has to ask for zero retention too.
- The reviewer gets the picture itself, the same way it gets your pictures now. Claude and Codex can look at pictures. Other AIs can only review them if they can.

## 5. Which AIs a client allows

- Each client gets a list of allowed AIs. For clients you have now, it holds what their agents use today. Everything new is off.
- Before you switch one on, the page says where the data goes, whether it is used for training and how long it is kept, with the date we last checked.
- One that trains on what it gets can't be switched on for a client at all. Only for your own work and for practice.

## 6. Spending limits

- **OpenRouter** can set the limit on the key itself. The app already asks for one.
- **Gemini** has a limit too, but [it is new and about 10 minutes late](https://aistudio.google.com/docs/billing). **MiniMax** has none that I found.
- So the app counts the cost of each answer from the vendor's price list, and stops at a limit you choose. It holds back enough for the question it is about to ask, so it stops before the limit and not after. If a price isn't known, it says so and doesn't start.

## The real tests, one at a time

Each one needs your OK first.

| Test | What it uses |
|---|---|
| OpenRouter, the free model | 5 questions, $0 |
| MiniMax with your key | 5 questions, less than 5 cents |
| Codex makes one picture, and a second one with a reviewer | 4 questions, of which 2 make pictures. About as much of your plan as 10 normal ones |
| Grok | None yet, because of the missing lock |

Gemini, the US address of MiniMax and all the later ones would be tested with fakes only and marked "not tried for real yet".

## In which order

1. The list of allowed AIs for each client, and the spending limit. Everything else leans on them.
2. The connector, with MiniMax and Gemini, and the real OpenRouter test.
3. Pictures with Codex, then through OpenRouter.
4. Grok's program, once it can be locked on Windows.
