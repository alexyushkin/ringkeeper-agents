<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-for-dark.svg">
    <img alt="Ringkeeper Agents" src="brand/svg/logo-for-light.svg" width="420">
  </picture>
</h1>

Build a team of AI agents and use it from any device. It runs in your own free Cloudflare account, on whichever AI you have.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/home-dark.png">
  <img alt="The home: a change that waits for approval, a box to ask a team, the teams of each client, and the computers" src="docs/pictures/home-light.png">
</picture>

**Status: early. The [first version](https://github.com/alexyushkin/ringkeeper-agents/releases/latest) is out, and isn't signed yet.** It has worked with real Claude and Codex in three test runs, on made-up work and data: a team shares the work, it moves from one computer to another on another AI, a reviewer sends results back, and nothing finished is redone. A change in a client's tools was made once, and only after a yes. On a real Cloudflare account it has done little so far. [What has been tried for real](docs/GUIDE.md#2-what-has-been-tried-for-real), and what only with made-up AIs and services.

**[How to set it up](docs/SETUP.md)**, with no terminal. Or **[let your AI app lead you](docs/SETUP-WITH-AI.md)**: Claude, ChatGPT, Grok or another. **[How everything works](docs/GUIDE.md)**, in the home and in the app. [What is new](CHANGELOG.md).

## Two parts

- **The home** (`home/`) is always online. It holds teams, jobs, progress and results, and can start a team on a schedule, or when a service such as your website's form calls its private link, or when another team of the same client is done. It alerts your phone when a team needs you, and turns what you tell a team "from now on" into a rule. A team can suggest rules too, and you decide. A new team can come from your description, from three ready ones or from a file. You open it in a browser, on a computer or a phone.
- **The helper** (`helper/`) runs on your computer. It asks the home for work, runs the AI and sends back each result as soon as it's finished.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/phone-dark.png">
  <img alt="A finished piece of work on a phone, with the lead's answer and each member's results" src="docs/pictures/phone-light.png" width="280">
</picture>

The pictures show made-up clients and work.

## Try it on one computer

You need [Node.js](https://nodejs.org) 24 or newer. Nothing is sent to Cloudflare or to an AI.

1. In `home/`, run `npm ci`. Copy `.dev.vars.example` to `.dev.vars` and put a password of at least 10 characters in it.
2. Run `npm run dev`, then open the address it shows and sign in.
3. Press **Add a computer**. In `helper/`, run the command it shows, then `npm run helper -- start`. Or use the app, see below.
4. Ask the team for something, such as "Find 10 suppliers of paper bags".

Under **Clients and their teams** you can make more teams, each for one client, and set who is in them: instructions, skills, AI, rules and limits. A reviewer checks the results without knowing who made them, and your home checks your writing rules itself.

To see the laptop switch, add a second computer with `--ai two --folder data-second`, start it with `--folder data-second`, and close the first one while it works. After about 5 minutes the second one carries on. Press **Remove** on the first one to move the work at once.

To see jobs side by side, pair one computer with `--ai one --ai two` and ask for "Find 4 suppliers and 4 ovens, then compare them". The two searches run at the same time, and the comparison starts when both are finished.

To see results sent back, ask for "Find 5 suppliers, send back 2". The reviewer returns the second one once, and only that one is made again. With "always send back 2" you are asked to decide after three tries.

To see the lead ask you something first, add "ask me first" to a request.

A member can have a main AI and up to three backups, under **Change** on the team's page. A backup goes on when the main AI is at its limit, down, signed out, has a refused key or can't start its model. You are still told what to fix. It never goes on because an AI refused a job or a check failed. Mark work as urgent if a backup should go on at once.

Each member has a level: Light, Standard or Strong. It decides which model works and how hard it thinks. You can also choose the exact model yourself. Each result says which AI and model made it, and why if it wasn't the main one. A client's work goes only to the AIs you allowed for that team, under **Change name, limits and AIs**.

## Claude and Codex

Tried in several real runs, with made-up work, on Windows. `--ai claude` or `--ai codex`, or both, runs the official program you installed and signed in to with your own plan. It gets no command line, and nothing on your computer outside its job's folder.

After you install or update one of them, the helper first checks that it stays in its folder: the real program tries to get out, led by a made-up AI on your computer. That takes about 10 seconds and uses nothing of your plan. If something gets out, that AI isn't used there. To run the check yourself, use `npm run check-locks -- claude` or `-- codex` in `helper/`.

## The helper as an app

For Windows there is an app, so nobody needs a terminal. It has a window and an icon in the tray that says whether the helper works. It starts when you sign in to the computer, starts the helper again after a crash, and keeps your keys in the system's own key store.

To make the installer yourself, run `npm ci` in `app/` and `helper/`, then `npm run installer` in `app/`. It isn't signed, so Windows warns before it opens it.

The newest version also has files for a Mac. Don't count on them yet: they aren't signed, can't update themselves, and no user has tried them.

## A key of your own, or a local model

None of these has been tried with the real service yet, only with made-up ones. In `helper/`:

- `npm run helper -- ai openrouter --model maker/model` uses [OpenRouter](https://openrouter.ai/models). It asks for your key, which stays on this computer. Each question costs money, so the key must have a spending limit. You set it on OpenRouter.
- `npm run helper -- ai openai --limit 5` uses the models of ChatGPT with a key, `ai grok --limit 5` Grok, `ai gemini --limit 5` a paid Gemini key, `ai groq --limit 5` Groq, `ai mistral --limit 5` Mistral, and `ai minimax --limit 5` MiniMax. The limit is in US dollars. This computer counts what each question costs and stops before it. `ai gemini-free` uses a free Gemini key. Mistral, MiniMax and the free key only do your own work, never a client's.
- `npm run helper -- ai ollama --model name` uses a model on this computer, through [Ollama](https://ollama.com). It is free and nothing leaves the computer, but it needs a strong one.

`npm run helper -- ai` shows what this computer uses, and `ai remove openrouter` takes one away with its key. Start the helper again after a change. An agent that may use any AI gets your plans first, then the paid keys, then the free ones.

## From your own Claude

Give a team work, see how it goes and read results in a chat with Claude, in the browser, on the computer or on the phone. In your home press **Connect Claude** and follow the steps there. You sign in on your home's own page and tick the clients Claude may see. None is ticked beforehand.

It can also suggest a team, or a change to one, if you tick that. Say in the chat what the team should achieve. The suggestion waits under **Needs you**, and nothing is made or changed until you save it.

Claude can't approve anything, answer a lead's question, make a rule or change a team. What a team read from Google stays in your home. You choose how many pieces of work it may give in 24 hours, and **Disconnect** ends it at once. What it reads goes to Anthropic, like everything in a chat with Claude.

ChatGPT can connect the same way, with the same limits: press **Connect ChatGPT**. OpenAI describes this for the Business, Enterprise and Edu plans, in the browser. What it reads goes to OpenAI. It hasn't been tried with the real ChatGPT yet.

Your home is always there for Claude, also while your computer is off. The work itself still needs a computer, or your home's own key (below). The real Claude Code has connected and used it on a home on one computer, with a made-up AI. From Claude in the browser, a home on Cloudflare was given one small piece of work on December 25, 2026.

## When no computer is on

Work waits, and the page says for which computer. Or your home goes on by itself: press **Add a key** under **When no computer is on** and choose the AI: OpenAI (the models of ChatGPT), Gemini, Grok, Groq, Mistral, MiniMax or OpenRouter. You can add several, and when one is out of money or doesn't answer, the next one goes on. Make a key just for this. Your home keeps it locked, never shows it again, counts what it costs and stops before the limit you choose. OpenRouter's limit is set on OpenRouter.

A ChatGPT or Claude plan can't do this. Each works only in its own program on a computer. A key is paid for by use, apart from any plan.

It starts once no computer that could do the job has been on for a minute. A member with **The web** can open public pages there too, but can't search, and PDFs from the web wait for a computer. So does work that needs a client's tools or changes something. A site your home opens can see your home's address, because Cloudflare adds it. The page shows what it cost this month. This too has only been tried with made-up services. It works for agents set to **Any AI**, or to an AI your home has a key for.

## The web

Open a team, press **What it can use** on a member and choose **The web**. It can then open public pages, and with Claude also search. It can't sign in, fill in forms or reach anything in your own network. A member has the web or the client's tools, never both.

## Files and pictures

On a team's page you can add notes, text files, PDFs, Word and Excel files and pictures. The lead gives each job the ones it needs. A PDF or Office file is turned into text and a picture is made smaller in your browser, before anything is sent to your home. A scanned PDF has no text: add its pages as pictures.

A team can also make pictures, with Codex and a paid ChatGPT plan, or with an OpenRouter key for about 3 cents each. Open the team, change a member and tick **Can make pictures**.

## Your clients' tools

**Do your teams need to look into accounts, such as Notion, Airtable or email?** If not, skip this part: research on the public web doesn't need it. If yes, there is [Ringkeeper Connect](https://github.com/alexyushkin/ringkeeper-connect), which is optional. You sign in to each account once, on your computer, and each team only reaches its own client. It works while that computer is on.

With it open on the same computer, a team can look things up in its client's tools, and ask you for changes there. In `helper/`:

1. `npm run helper -- link` shows your clients in the home and in Connect, and which names clearly fit.
2. `npm run helper -- link "Harbor Bakery" "Harbor"` says that they are the same client. The team can never reach another one.
3. In the home, open the team, press **What it can use** on an agent, choose **The client's tools** and tick the accounts it needs, such as Airtable.

When an agent asks for a change, it waits under **Needs you** at the top of the home's first page, with exactly what will be sent and why. One computer makes it once after you press **Approve**. If no clear answer comes back, nobody repeats it. A computer looks whether it is there, and settles it only when that is certain. Otherwise you see what was found, and say whether it happened.

If something may only run on certain computers, choose them on the team's page: **Where it works** for an agent, or **Choose** next to a connection. While none of them is on, the work waits, and the page says for which one.

From Google, only its own tools that read can be used, such as searching Gmail. Google allows keeping what they find for 30 days at most. So 30 days after a work first gets one of them, your home deletes everything that work wrote since, also the final answer. The page shows the day, and you can delete it earlier. It is also deleted when Google is disconnected.

Tools that open a web address can't be used. `npm run helper -- unlink "Harbor Bakery"` takes it back.

## Tests and versions

`npm test` in `home/` and in `helper/`. In `app/`, run `npm run build` first. They use made-up AIs and data only.

`starter/` is the nearly empty copy that people get in their own GitHub. Each build there fetches the newest released home. The home, the helper and the app always have the same version. To make one: `node home/release/version.mjs 0.2.0`, write in [CHANGELOG.md](CHANGELOG.md) what is new, merge it, then push the tag `v0.2.0`. GitHub builds, tests and publishes the rest.

How everything works is in [docs/GUIDE.md](docs/GUIDE.md), the plan in [docs/SPEC.md](docs/SPEC.md), and choices are in [docs/DECISIONS.md](docs/DECISIONS.md).

MIT license. `home/public/pdf` holds Mozilla's PDF.js, under the Apache License 2.0.
