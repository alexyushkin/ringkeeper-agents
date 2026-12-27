# Set up Ringkeeper Agents

About 15 minutes. You need no terminal and nothing you have to pay for, except an AI: your own Claude or ChatGPT plan, an OpenRouter key, or a model on your computer.

> **New.** Steps 1 to 3 worked on a real Cloudflare account, with a Windows computer and Claude. Alerts worked on an iPhone. The rest hasn't been tried there yet.

**Rather be led?** Your AI app, such as Claude, ChatGPT or Grok, can take you through it, and press the buttons if it can use your browser. [Copy the text for it](SETUP-WITH-AI.md).

## 1. Your home

Your home is a web page of your own that is always online. It runs in your free Cloudflare account.

1. Make a free account at [Cloudflare](https://dash.cloudflare.com/sign-up) and one at [GitHub](https://github.com/signup), if you don't have them.
2. Press this button: [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/alexyushkin/ringkeeper-agents/tree/main/starter)
3. Choose your GitHub account, or connect it when Cloudflare asks. It puts a small copy into your GitHub account. The copy holds nothing private, but you can tick **Create private Git repository**.
4. Choose a password of at least 10 characters where it says HOME_PASSWORD. The **Project name** becomes part of your home's address, and the name of the copy on GitHub. If you already have a repo with that name, choose another one. Leave everything else as it is, and press **Deploy**.
5. After a few minutes Cloudflare shows the address of your home. It ends in workers.dev. Open it, sign in with your password, and bookmark it. For your phone, see [On your phone](#on-your-phone).

## 2. A computer that does the work

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/app-dark.png">
  <img alt="The app's first window: the home's address, a code, a name for this computer, and the AIs that may work here" src="pictures/app-light.png" width="300" align="right">
</picture>

1. On a computer with Windows, get the app from the [newest version](https://github.com/alexyushkin/ringkeeper-agents/releases/latest): the file **Setup .exe**.
2. Open it. Until it is signed, Windows warns first. Press **More info**, then **Run anyway**.
3. In your home, press **Add a computer**. It shows an address and a code.
4. Copy both into the app, tick the AIs that may work there, and press **Add this computer**.

The app is for Windows only for now. It stays in the tray and starts when you sign in to the computer. A dot on its icon says that something needs you. You can add more computers the same way: when one is off, another one goes on with the work.

**Which AI?**

- **Claude** or **Codex** use your own plan, through the official program. If it isn't on the computer, the app links to how to install it. If it is signed out, press **Sign in**: the program's own window opens, and nobody else sees your sign-in.
  Before a team works for a client, look at one setting: ChatGPT Plus and Pro use what you send for training until you switch off **Improve the model for everyone** in ChatGPT, under **Settings**, **Data controls**. Claude has **Help Improve our AI models** in your account, under **Settings**, **Privacy**.
- **OpenRouter** takes a key you pay for by use. Give the key a spending limit there. It stays in this computer's own key store.
- **OpenAI**, **Gemini**, **Grok**, **Groq**, **Mistral** or **MiniMax** can be added later, under **Add or change an AI**, with a key of yours. You choose how much it may spend, and the app counts it and stops before that. Mistral, MiniMax and a free Gemini key only do your own work, never a client's, because they may learn from what they get. None of them has been tried with the real service yet.
- **A model on this computer** is free and nothing leaves the computer. It needs [Ollama](https://ollama.com/download) and a strong computer.
- **Practice AI** is made up and free. It only shows how things work.

<br clear="right">

## 3. Your first team

Your home has a team to start with. Write what it should do and press **Ask the team**. A client or project can have several teams that work apart from each other. Under **Clients and their teams** press **Add a team**, or **New client or project**. There you can describe another one, choose a ready one, or start empty. Each team works for one client.

## 4. If you like

- **Another AI for one agent, or a stronger one.** On the team's page press **Change** next to the agent. Choose its level and its AI, and press **Suggest backups** for who goes on if that AI can't. The exact models are folded away under **Choose exact models**.
- **Which AIs a team may use.** On the team's page press **Change name, limits and AIs** and tick them. A new AI stays off for a client's team until you do.
- **Pictures.** On the team's page press **Change** next to a member and tick **Can make pictures**. Codex makes them, and that needs a paid ChatGPT plan. Or choose **OpenRouter** as this member's AI: about 3 cents each, also with every computer off.
- **Do your teams need to look into accounts, such as Notion, Airtable or email?** If not, skip this: research on the public web doesn't need it. If yes, use [Ringkeeper Connect](https://github.com/alexyushkin/ringkeeper-connect), which is optional. You sign in to each account once, on your computer, and each team only reaches its own client. It works while that computer is on. [Download it](https://github.com/alexyushkin/ringkeeper-connect/releases/latest), add your clients and their accounts there, and press **Choose clients** in the app. It suggests which client is which if the names clearly fit, and shows whose accounts they are. Check that, then press **Yes, this is the one**. Then choose on the team's page what each agent may use. Every change waits for your yes.
- **Your home and its alerts on your phone.** The steps are [below](#on-your-phone). Your home and the app show them too.
- **Teams that start by themselves.** On the team's page, **Add a schedule** starts it at set times. **Add a private link** starts it when something happens: your website's form, Zapier, n8n or another service sends it to the link.
  1. Write what the team should do each time, and how often it may start in 24 hours. Press **Make the link**.
  2. Copy the link. It is shown only once.
  3. In the service, find where it can call an address, often called a webhook, and paste the link there. If it asks how to send, choose POST, and JSON if you can.
  4. Send a test from there. The work shows on your home's first page.

  Whoever has the link can start that team, but can't see or approve anything. What comes through it is information for the team, never an instruction. If the link got into the wrong hands, press **New link**: the old one stops at once.

  **Start after another team** starts it when another team of the same client is done, such as a team that writes after one that researches. You choose whether that team's answer goes along.
- **Your teams from your own Claude.** In your home press **Connect Claude** and copy the address there.
  1. Open [Claude's connector page](https://claude.ai/customize/connectors) in a browser and sign in.
  2. Press **+ Add**, then **Add custom connector**.
  3. Paste the address and press **Continue**. Name it Ringkeeper Agents.
  4. For the sign-in, choose **OAuth** and **Automatic registration (DCR)**. Press **Add**.
  5. Press **Connect**. Your home opens. Sign in there, tick the clients Claude may see, choose how many pieces of work it may give in 24 hours, and press **Allow**.
  6. In a new chat, ask: "Which Ringkeeper teams do I have?"

  Tick **It may suggest teams and changes to them** if Claude should also help you set up teams. Then you can say in a chat what a team should achieve. The suggestion waits in your home, and nothing changes until you save it.

  **ChatGPT instead:** press **Connect ChatGPT** in your home and follow the steps there. OpenAI describes this for the Business, Enterprise and Edu plans, in the browser. It hasn't been tried with the real ChatGPT yet.

  If Claude doesn't see your teams, press **+** in the chat, then **Connectors**, and turn on Ringkeeper Agents. On a Team or Enterprise plan an owner adds the connector first, in the organization's settings.

  Claude then gives your teams work and reads what they made. It can't approve or change anything in your home. Press **Allow** only if you have just started this in Claude yourself. Under **Claude** in your home you can change the clients or press **Disconnect**.
- **Work while no computer is on.** Your home can go on by itself with a key of yours. A ChatGPT or Claude plan can't do this.
  1. Under **When no computer is on**, press **Add a key**.
  2. Choose the AI: OpenAI (the models of ChatGPT), Gemini, Grok, Groq, Mistral, MiniMax or OpenRouter.
  3. Press **Make a key**. Make one just for this on the page that opens, and copy it.
  4. Paste it, write how many dollars it may spend, and press **Add the key**.

  You can add several. Such work can open public web pages, but can't search the web, read PDFs from it or use a client's tools. It is for agents set to **Any AI**, or to an AI your home has a key for.

## On your phone

Give out work, answer your teams and get alerts on your phone. A computer still does the work.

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

## Updates

**Your home** says when a new version is ready. It looks twice a day while its page is open. Press **Look for a newer version** to look at once. To update with one button, make a private build link once: in Cloudflare open **Workers & Pages**, choose your home, then **Settings**, **Builds**, **Deploy Hooks**. Press **Add**, give it any name, choose the branch **main**, press **Save** and copy the link. In your home open **Updates** and paste it. It can only build your home again.

Without a link: on GitHub open your own copy of the home, open **README.md**, press the pencil, add a word and press **Commit changes**. Cloudflare then builds your home again, with the newest version. Leave the other files as they are: the name of your home and its store are in them. Cloudflare's own **Retry build** doesn't work on the first build of a home.

**The app** updates itself while its window is closed and nothing is going on, or when you press **Update now**.

Your teams, work, settings and keys stay as they are.

## Keep a copy, or move

In your home, press **Save or restore**. The file has your teams, work, notes and files. It has no keys, passwords or computers, and nothing from Google. Type a password there first if you want the file locked, and write it down: nobody can open the file without it. In a new home, choose that file there, then add your computers again, and connect Claude again if you use it.

## If something doesn't work

- **"No computer is on"**: look at the app on that computer. Its icon has a grey dot when it is off.
- **"Can't reach your home"**: check the internet there. Finished work is kept, and sent once the connection is back.
- **An AI is signed out, or its key is refused**: the app and your home say which one, and what to do.
- **You forgot the password**: in Cloudflare open your home, then **Settings**, **Variables and Secrets**, and give HOME_PASSWORD a new value. Everybody has to sign in again, and Claude has to be connected again.
- **Your home shows an error after an update**: your data is safe. In Cloudflare open your home, then **Deployments**, and press **Build** next to the newest one to see why. Then press **Retry build** there.
- **Removing the app** leaves what the helper kept, in the folder .ringkeeper-agents in your user folder. Press **Leave this home** in the app first if you want its keys gone.

## On a server

Without a screen there is no app. Install [Node.js](https://nodejs.org) 24 or newer, get this repo, and in `helper/` run the command your home shows under **On a server, without the app**, then `npm run helper -- start`. To update, get the newest version of the repo and start it again.
