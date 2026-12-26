// Where an AI sends what it works with, whether that is used for training and how long it is kept, in words for the page.
// Only what the vendors' own pages say. What they don't say is named too, never guessed.
import { OLLAMA, OPENROUTER } from "./chat.ts";
import { GEMINI, GEMINI_FREE, GROK, GROQ, MINIMAX, MISTRAL, OPENAI } from "./models.ts";

/** When this was last compared with the pages it comes from. */
export const DATA_CHECKED = "December 25, 2026";

/** Claude: https://code.claude.com/docs/en/data-usage and
 * https://privacy.claude.com/en/articles/12109829-how-do-i-change-my-model-improvement-privacy-settings.
 * Codex: https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance and
 * https://help.openai.com/articles/7730893. Neither program tells the helper how that setting stands.
 * OpenRouter: https://openrouter.ai/docs/guides/routing/provider-selection, with what shared/chat.ts asks for.
 * Ollama: shared/chat.ts refuses models that run in its cloud.
 * OpenAI: https://developers.openai.com/api/docs/guides/your-data. Grok: https://docs.x.ai/developers/faq/security.
 * Groq: https://console.groq.com/docs/legal/services-agreement, 4.2, and https://console.groq.com/docs/your-data.
 * Mistral: https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training.
 * MiniMax: https://platform.minimax.io/protocol/terms-of-service.
 * Gemini: https://aistudio.google.com/docs/terms and https://aistudio.google.com/docs/usage-policies. */
const TABLE: Record<string, string> = {
  Claude: "Goes to Anthropic. With a personal plan, it may be used for training unless \u201cHelp Improve our AI models\u201d is off in your Claude account, under Settings, Privacy. With it off, it is kept for 30 days. A Team or Enterprise plan doesn't train on it unless you agree.",
  Codex: "Goes to OpenAI. With ChatGPT Plus or Pro, it is used for training until you switch off \u201cImprove the model for everyone\u201d in ChatGPT, under Settings, Data controls. How long it is kept isn't stated. A Business or Enterprise plan doesn't train on it by default.",
  [OPENROUTER]: "Goes to OpenRouter, and from there to a provider of the model. Only providers are used that say they don't collect it or train on it.",
  [OPENAI]: "Goes to OpenAI. With a key it isn't used for training unless you agree to that there. OpenAI keeps it for up to 30 days to look for misuse. It never gets what was read from Google Workspace.",
  [GROK]: "Goes to xAI. It isn't used for training unless you agree to that there. xAI keeps it for 30 days. It never gets what was read from Google Workspace.",
  [GROQ]: "Goes to Groq, which is not the company that makes Grok. By its terms it may not use it for training. It keeps nothing, unless something goes wrong or looks like misuse: then for up to 30 days. It never gets what was read from Google Workspace.",
  [MISTRAL]: "Goes to Mistral. It may improve its services with it unless you switch that off there, under Admin, Privacy. This app can't see how that is set, so Mistral never works for a client. How long it is kept isn't stated clearly.",
  [MINIMAX]: "Goes to MiniMax. Its terms allow it to improve its services with what it gets, so it never works for a client. How long it is kept isn't stated clearly.",
  [GEMINI]: "Goes to Google. With a paid key it isn't used for training. Google keeps it for 55 days to look for misuse. It never gets what was read from Google Workspace.",
  [GEMINI_FREE]: "Goes to Google, which uses it for training, and people there may read it. So it never works for a client. Google says not to send it anything sensitive, confidential or personal. In the EU, Switzerland and the UK, it allows only paid keys.",
  [OLLAMA]: "Stays on the computer that does the work.",
};

export const dataUse = (ai: string): string => (Object.hasOwn(TABLE, ai) ? TABLE[ai] : /^practice ai\b/i.test(ai) ? "Made up. It stays on the computer that does the work." : "Your home doesn't know where this one sends it.");
