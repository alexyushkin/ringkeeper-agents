/** The guide for the user's own AI app, such as Claude, ChatGPT or Grok: how to lead somebody through the setup. */
export const AI_GUIDE = "https://github.com/alexyushkin/ringkeeper-agents/blob/main/docs/SETUP-WITH-AI.md";

/** What the user copies into it. `where` says how far they are, and never holds anything secret. */
export const textForAi = (where: string) => `${where} First read this guide and follow it: ${AI_GUIDE}
Lead me one step at a time. If you can use my browser, do the clicking and let me watch. I sign in, choose passwords and paste keys myself, never here in the chat. If you can't open the guide, tell me, and I'll paste it here.`;

export const FROM_THE_START = "Help me set up Ringkeeper Agents, from the start.";
