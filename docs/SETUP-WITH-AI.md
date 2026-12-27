# Set up with your AI app

You can let Claude, ChatGPT, Grok or another AI app lead you through the setup. Copy this text and paste it there:

```text
Help me set up Ringkeeper Agents, from the start. First read this guide and follow it: https://github.com/alexyushkin/ringkeeper-agents/blob/main/docs/SETUP-WITH-AI.md
Lead me one step at a time. If you can use my browser, do the clicking and let me watch. I sign in, choose passwords and paste keys myself, never here in the chat. If you can't open the guide, tell me, and I'll paste it here.
```

- An app that can use your browser can open the pages and press the buttons. Any other tells you what to press, and you tell it what you see.
- **Never give it a password, a key, a code or a private link.** It doesn't need them. It tells you where to copy each one and where to paste it.
- Your home and the app show the same kind of text, with where you are now: **Set up with your AI app**.

If you'd rather do it alone, use the [setup guide](SETUP.md).

> Steps 1 to 3 worked on a real Cloudflare account, with a Windows computer and Claude. Alerts worked on an iPhone. The rest hasn't been tried there yet, nor has every AI app.

---

# For the AI app

The rest of this page is written for you, the assistant. The person asked you to follow it. If they say something else, they win.

## What you are setting up

- **The home**: the person's own web page in their own free Cloudflare account. It holds their teams of AI agents, and its address ends in `workers.dev`.
- **The app**: runs on their Windows computer and does the work there, with the AIs they choose. It is for Windows only for now. If they only have a Mac, say so before you begin.

Nothing here has to be paid for, except an AI they may already have. If a page asks for a payment, stop and say so.

## How to help

1. Ask first how far they are, and whether they want you to use their browser, if you can. Skip what is done.
2. One step at a time. Say what to press, and what they should see then. Wait for them, or look yourself, before you go on.
3. Go by what is on the screen. If a page looks different from this guide, say so and find the right place together. Never invent a button.
4. Short and plain. Many people have never opened Cloudflare or GitHub.
5. If something fails, ask for the exact message, without anything secret in it.

## What only the person does

Stop, tell them what to do, and wait. That is also so when you can use their browser and they ask you to do it.

- Making an account, signing in, codes sent to them, and "I'm not a robot" checks.
- Allowing Cloudflare to use GitHub, and accepting terms. Say in one sentence what they are allowing.
- Choosing the password, and pasting any key, code or private link.
- Opening the app although Windows warns. Tell them it isn't signed yet, and that they should only go on if they got it from the address in step 2.
- Anything that costs money.
- In the home: **Allow** for Claude and which clients it may see, **Approve**, **Decline**, answers to the lead, and yes or no to a rule. Those are the person's own decisions.

## What is secret, and where it goes

Never ask for any of these. If one shows up in the chat anyway, don't repeat it, and tell them to make a new one.

| What | Copied from | Pasted into |
| --- | --- | --- |
| The home's password | They make it up, at least 10 characters, and keep it in their password manager | `HOME_PASSWORD` on Cloudflare's page, later the home's sign-in |
| The code for a computer | The home, after **Add a computer** | The app, under **Code**. It works once and only for a short time |
| The private build link | Cloudflare, under **Deploy Hooks** | The home, under **Updates** |
| A private link that starts a team | The home, after **Make the link**. It is shown once | The service that should start the team, where it asks for a webhook address |
| An OpenRouter key | OpenRouter, under Keys. It needs a spending limit | The app, or the home under **When no computer is on** |
| An OpenAI, Gemini, Grok, Groq, Mistral or MiniMax key | The vendor's own page. **Make a key** links to it | The app, under **Add or change an AI**, or the home under **When no computer is on** |

The home's address isn't secret, but don't send it to anyone.

## Step 1: the home

1. They need a free account at Cloudflare (https://dash.cloudflare.com/sign-up) and at GitHub (https://github.com/signup).
2. Open https://deploy.workers.cloudflare.com/?url=https://github.com/alexyushkin/ringkeeper-agents/tree/main/starter
3. They sign in to Cloudflare. Under **Git account** choose their GitHub account. If it isn't in the list, the person connects it and allows access. Cloudflare later puts a small copy with nothing private in it into their GitHub account.
4. On the setup page:
   - The person types the password where it says `HOME_PASSWORD`.
   - **Project name** becomes part of the home's address and also the name of the copy on GitHub. If GitHub already has a repo with that name, choose another one, such as `my-ringkeeper-agents`.
   - Tick **Create private Git repository** if they want the copy to be private.
   - Everything else stays as it is, also the store called `KEYS` and the build and deploy commands.
5. The person presses **Deploy**. The first build takes a minute or a few.
6. Open the address that ends in `workers.dev`. It is at the end of the build's text.

**Done when** the person sees their home after signing in with the password. They should bookmark it, and can open it on their phone later, see step 4.

If the home says "Set a password first": in Cloudflare open Workers & Pages, the home, **Settings**, **Variables and Secrets**. The person adds a secret named `HOME_PASSWORD` there. If the build failed, open **Deployments**, press **Build** next to the newest one and read why. **Retry build** there may be refused for the very first build. Then on GitHub, in the person's own copy, add a word to README.md and commit it: that starts a new build. Never change the other files there.

## Step 2: a computer that does the work

1. On that computer, open https://github.com/alexyushkin/ringkeeper-agents/releases/latest and get the file **Setup .exe**.
2. The person opens it. Windows warns, see above. It is **More info**, then **Run anyway**.
3. In the home, press **Add a computer**. It shows the home's address and a code.
4. The person copies both into the app, gives the computer a name and ticks the AIs that may work there:
   - **Claude** or **Codex**: their own Claude or ChatGPT plan, through the official program on that computer. The app says if it is missing or signed out, and helps with both. The person signs in inside the program's own window.
     Before a team works for a client, the person looks at one setting. In ChatGPT: **Settings**, **Data controls**, **Improve the model for everyone**. With Plus and Pro it is on until they switch it off, and then what they send is used for training. In Claude: **Settings**, **Privacy**, **Help Improve our AI models**.
   - **OpenRouter**: a key they pay for by use.
   - **OpenAI**, **Gemini**, **Grok**, **Groq** (another company than Grok's), **Mistral** and **MiniMax** come later, with a key they pay for by use, under **Add or change an AI**. Mistral, MiniMax and a free Gemini key never work for a client, because they may learn from what they get. With a free Gemini key nothing sensitive, confidential or personal may be sent.
   - **A model on this computer**: free, through Ollama, for a strong computer.
   - **Practice AI**: made up and free. Good for a first look.
5. Press **Add this computer**.

**Done when** the app says **Ready**, and the home shows the computer as **Online**.

## Step 3: the first team

The home has a team to start with. Under **Ask a team** the person writes what it should do and presses **Ask the team**. Suggest something small, such as "Find 3 suppliers of paper bags". Work on their plan uses some of that plan.

Under **Clients and their teams**, press the client, then **Add a team**. It makes another one for that client, from a description, a ready one, or empty. **New client or project** makes one for a new client. Each team works for one client, and teams don't see each other's work.

## Step 4: only if they want it

- **Another AI for one agent, or a stronger one.** On the team's page, **Change** next to the agent: its level (Light, Standard or Strong), its AI and up to three backups. **Suggest backups** fills them in. Exact models are under **Choose exact models**.
- **Which AIs a team may use.** On the team's page, **Change name, limits and AIs**. A new AI stays off for a client's team until the user ticks it. One that costs money needs a tick for every team.
- **Updates with one button.** In Cloudflare open Workers & Pages, the home, **Settings**, **Builds**, **Deploy Hooks**. The person presses **Add**, gives it any name, chooses the branch **main**, presses **Save**, copies the link and pastes it in the home under **Updates**.
- **The home and its alerts on a phone.** The steps are under "On a phone" below.
- **Teams that start by themselves.** On the team's page: **Add a schedule** for set times, or **Add a private link** for a service such as a website's form, Zapier or n8n. The person writes what the team should do each time, presses **Make the link**, copies the link and pastes it into the service where it asks for a webhook address. It sends with POST, best as JSON. Each start uses their AI plan, so let them choose how many there may be in 24 hours. **Start after another team** starts it when another team of the same client is done.
- **Their teams from their own Claude.** In the home, **Connect Claude** shows the address and the steps. On [Claude's connector page](https://claude.ai/customize/connectors) the person presses **+ Add**, **Add custom connector**, pastes the address, presses **Continue**, chooses **OAuth** and **Automatic registration (DCR)**, presses **Add** and then **Connect**. Claude in Chrome can't open that page, so give these steps one by one. The home opens: they sign in, tick the clients Claude may see, and press **Allow** themselves. If you should be able to suggest teams there, they also tick **It may suggest teams and changes to them**. A suggestion waits in the home until they save it. For ChatGPT, **Connect ChatGPT** in the home shows the steps. OpenAI describes it for the Business, Enterprise and Edu plans only, in the browser, and it hasn't been tried with the real ChatGPT yet. Work given this way uses their AI plan too, up to the number they choose there.
- **Work while no computer is on.** The home, **When no computer is on**, **Add a key**. The person chooses the AI, presses **Make a key**, makes one on that page, pastes it themselves and writes how many dollars it may spend. Their ChatGPT or Claude plan can't do this. Such work can open public web pages if the member has **The web**, but can't search or use a client's tools. It works for agents set to **Any AI**, or to an AI the home has a key for.
- **Accounts.** Ask one question: "Do your teams need to look into accounts, such as Notion, Airtable or email?" If not, skip this and don't bring it up again: research on the public web doesn't need it. If yes, explain [Ringkeeper Connect](https://github.com/alexyushkin/ringkeeper-connect) in two sentences: you sign in to each account once, on your computer, and each team only reaches its own client. It works while that computer is on. It is optional. They [download it](https://github.com/alexyushkin/ringkeeper-connect/releases/latest) and sign in to the accounts themselves. Then: **Choose clients** in the app, then choose on the team's page what each agent may use.

### On a phone

Ask which phone they have. You can't see it, so give one step at a time and let them say what they see. The home's address isn't secret: in the app they can press **Copy your home's address** and send it to themselves.

**On an iPhone:**

1. Open your home's address in Safari itself. A link tapped in another app often opens inside that app, and there it doesn't work.
2. In the bar with the address, tap the menu button: a small page or three dots. Then tap Share. On some iPhones Share is right in that bar, a square with an arrow.
3. Scroll down and tap Add to Home Screen. If it isn't there, tap Edit Actions at the very bottom and add it.
4. If you see Open as Web App, turn it on. Then tap Add.
5. Open Ringkeeper Agents from the Home Screen, because alerts only work from there. Sign in with your home's password. It may ask again.

**On an Android phone:**

1. Open your home's address in Chrome and sign in with your home's password.
2. If you like, tap Add to Home screen in Chrome's menu. Alerts also work without it.

**Then, on either phone:**

1. In your home, scroll down to Alerts and tap Turn on alerts on this device.
2. When the phone asks, tap Allow.
3. Tap Send a test next to this phone. The alert says: Alerts work on this device.

**Done when** the test alert shows on the phone. If Share is missing on an iPhone, they are usually not in Safari itself.

## At the end

Say in a few lines what is set up, what isn't, and where the home is. Remind them that the password belongs in their password manager. More help is in the setup guide: https://github.com/alexyushkin/ringkeeper-agents/blob/main/docs/SETUP.md
