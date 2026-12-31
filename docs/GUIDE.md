# How Ringkeeper Agents works

Everything that is built, and how it behaves, as of version 0.1.17. To set it up, see [SETUP.md](SETUP.md). For why something is the way it is, see [DECISIONS.md](DECISIONS.md).

**Contents**

1. [The idea](#1-the-idea)
2. [What has been tried for real](#2-what-has-been-tried-for-real)
3. [From a request to an answer](#3-from-a-request-to-an-answer)
4. [The home, page by page](#4-the-home-page-by-page) (online)
5. [The app on your computer](#5-the-app-on-your-computer) (desktop)
6. [Teams and their agents](#6-teams-and-their-agents)
7. [Which AI does the work](#7-which-ai-does-the-work)
8. [Clients' tools and approvals](#8-clients-tools-and-approvals)
9. [The web, files and pictures](#9-the-web-files-and-pictures)
10. [Teams that start by themselves](#10-teams-that-start-by-themselves)
11. [How a team learns](#11-how-a-team-learns)
12. [Your phone, and your own Claude](#12-your-phone-and-your-own-claude)
13. [When something goes wrong](#13-when-something-goes-wrong)
14. [Who sees what, and what is kept](#14-who-sees-what-and-what-is-kept)
15. [Updating, saving and moving](#15-updating-saving-and-moving)
16. [All limits](#16-all-limits)
17. [What it can't do](#17-what-it-cant-do)
18. [Under the hood](#18-under-the-hood)

## 1. The idea

You have teams of AI agents. You ask a team for something, it splits the work, does it, checks it and gives you one answer with sources. Two programs make that happen:

| | The home (online) | The app (desktop) |
|---|---|---|
| **What it is** | A web page of your own, always on | A small program with a window and an icon in the tray |
| **Where it runs** | In your own free Cloudflare account | On your Windows computer, or several |
| **What it does** | Keeps teams, work, results, rules and approvals. Decides who does what | Asks the home for a job, runs the AI, sends each result back |
| **What it never does** | Use your Claude or ChatGPT plan | Decide who may see what, or approve anything |
| **You use it for** | Everything: asking, answering, approving, setting up | Adding the computer, choosing its AIs and clients |

The app contains the **helper**, the part that does the work. A server without a screen can run the helper alone, with commands.

The home doesn't depend on one computer or one AI. If a computer goes off in the middle of a job, another one carries on from the last finished result.

**A few words**

- **Client**: who the work is for. **My own work** is there from the start. You can rename or delete it like any other. Some AIs, such as MiniMax, only do your own work. So while there is no such place, a new client has the tick **This is my own work, not a client's**.
- **Team**: agents that work for one client. A client can have several teams.
- **Lead**: splits the request into jobs and writes the final answer. **Member**: makes the results. **Reviewer**: checks them.
- **Job**: what one member gets to do. It has one or more **results**.

## 2. What has been tried for real

Everything below is built and tested automatically, with made-up AIs, services and clients, on Linux and Windows. That shows that the rules hold. It doesn't show how well a real AI or service plays along. This is what has been used for real, up to December 26, 2026:

| | Tried for real | Only with made-up AIs or services so far |
|---|---|---|
| **The home on Cloudflare** | Set up, updated and used in a real account | A home with years of work, a day that uses up the free amounts |
| **The app** | Installed and updated on Windows | The Mac version, by a user |
| **Claude and Codex on your plan** | Yes, in several runs with made-up work, also a backup that went on after a sign-out | The other reasons to switch: a limit by the newest rules, a refused key, a service that is down |
| **The home working by itself** | | All of it: with every computer off and a key of its own |
| **Two computers** | Two helpers on one computer, one of them killed in the middle | Two separate computers |
| **Files and pictures** | One picture made with Codex | A picture's whole way through a team, pictures from OpenRouter, a real AI looking at a picture or PDF you added |
| **Keys: OpenRouter, OpenAI, Gemini, Grok, Groq, Mistral, MiniMax** | | All of them |
| **A model on the computer (Ollama)** | | Yes |
| **Clients' tools through Ringkeeper Connect** | A page in a real Notion was found and read. Real AIs asked for a change and it was made once after a yes, with a stand-in for Connect | A change in a real service |
| **Google** | | All of it |
| **Reading the web** | A team with Claude that searches and reads, and Codex that opens the links to check them | |
| **Lists** | A team that adds to its list on a schedule | The other kinds of list |
| **Projects** | | All of it |
| **Alerts** | An iPhone | An Android phone |
| **Your teams from Claude** | From Claude in the browser, one small piece of work | On the phone, several at once |
| **Save and restore** | | Into a new home on Cloudflare |

[DECISIONS.md](DECISIONS.md) describes each real run, with what went wrong in it.

## 3. From a request to an answer

1. **You ask.** On the home's first page you choose a team, write what you want and press **Ask the team**. A schedule, a private link, another team or your own Claude can start a team too.
2. **The lead plans.** It splits the request into jobs, one result for each thing you asked for, and says which jobs have to wait for others. A short list, such as five subject lines, can be one result. It may ask you up to 3 questions along the way.
3. **The home gives out jobs.** A computer that is on, has the right AI and may do this job gets it. By default two jobs of a request run at the same time.
4. **The member works.** The AI is asked once for each result, and each finished result goes to the home at once. That is why nothing finished is lost when a computer goes off.
5. **The home checks.** It checks your writing rules itself, without an AI. It also takes out keys and passwords it recognises.
6. **The reviewer checks.** It gets the job, the results, their sources and the team's rules. It doesn't learn who made them or on which AI. What isn't right goes back with a reason, and only that is made again.
7. **You decide where needed.** A result that was sent back twice and still isn't right waits for you, and so does every change to a client's tools, apart from saves you ticked to go in by themselves. With **Finish without me** such a result is used, and the final answer names it with what was wrong. A change still waits for you.
8. **The lead answers.** When the jobs are done, it gives out more if something is missing, or writes one answer with sources.

While it runs, you can close the page. Alerts on your phone tell you when the team needs you.

**Points and sources.** A result lists its points, each marked as checked or assumed, with links. A link counts as a source only if that page was really opened. A tool counts only if it really gave an answer. Otherwise the home or the helper leaves the source out and marks the point as assumed.

## 4. The home, page by page

You open it in any browser and sign in with your password. You stay signed in for 30 days on that device. It works in light and dark, and on a phone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/home-dark.png">
  <img alt="The first page of the home, with made-up clients and work" src="pictures/home-light.png">
</picture>

### The first page

From top to bottom. Some parts only show when there is something in them.

| Part | What it is for |
|---|---|
| **Version ... is ready** | A newer version, what is new in it, and **Update** |
| **A line about AI models** | Only when it matters to you: a model your agents use is being shut down or its data rules changed, or an AI you have got a new model. **OK** closes it |
| **Needs you** | Everything that waits for you, from all teams: changes to approve, questions of a lead, results to decide, teams your Claude suggests |
| **A line about Ringkeeper Connect** | Only with a second client and no Connect linked. **Don't show this again** closes it for good |
| **New in your clients' tools** | What an account can do now that it couldn't before |
| **What your teams learned** | New rules from your own words, with what they change and **Undo**, and suggestions to accept or not. Nothing here holds work up |
| **Ask a team** | The box for a new request. Click the team and type a part of its name or its client's to find another one. It can be marked as urgent. The microphone in the box turns up to two minutes of speech into text in the box, through your own Cloudflare account, which keeps no recording. The home uses at most 30 minutes a day of what Cloudflare gives for free |
| **Projects** | Up to five projects: first those that need you or go on, with how many steps are accepted. With more than five, type a part of a name or a client's to open any of them. **New project** |
| **Work** | All work, 5 at a time, the newest first, with how far it is. The buttons below turn the pages, on a phone also straight to the first and the last one. The list beside them shows 10 or 20 instead. Each phone or computer remembers its own choice |
| **Clients and their teams** | Each client folds open to its teams. **Add a team**, **Rename or delete client**, **New client**. A team is renamed and deleted on its own page |
| **Computers** | Each computer: online or not, its AIs, what it is doing, and what is wrong. **Add a computer**, **Try again**, **Remove** |
| **When no computer is on** | Keys with which your home can work by itself, and what that cost this month |
| **Give work from your AI app** | Your own Claude or ChatGPT, what it may see, and **Disconnect** |
| **Alerts** | Which phones and browsers get alerts, and **Send a test** |
| **This home** | The version, **Look for a newer version**, **Save or restore**, **Updates**, **Set up with your AI app** and **AI models** |

### A piece of work

- The request, how it stands, and what happens now or what it waits for, in words: for example that the lead is writing the answer, or which computer is off. Of a long request or answer you see the start. **Show all of it** opens the rest.
- **The lead's answer**, with **Edit the answer** and earlier versions.
- Each job with its results. Each result folds open to its details and sources, and says which computer, AI and model made it, and why another AI took over if one did. You can see all versions, and edit any result that passed.
- For a result that waits for you: **Accept as it is**, **Edit it**, **Send back** with a comment, or **Drop it**.
- **Limits**: jobs, minutes and waiting used so far.
- **What it looked up with**: each tool, how often, and how many keys were hidden from the AI.
- **What happened**: the full history, the older part folded up.
- **Say what to do next time** turns your words into a rule for the team.
- While it runs: **Mark as urgent** and **Stop**. Everything finished is kept.
- When it ended early: **Go on**. See [When something goes wrong](#13-when-something-goes-wrong).
- When it is over: **Delete**. The request, results and history go. Rules and notes the team kept stay. It isn't possible while it's open whether a change was made.

### A team

| Part | What you set there |
|---|---|
| **Who is in it** | The agents. **Change** (instructions, level, AI, backups, pictures, skills), **What it can use**, **Where it works**, copying to another team, removing |
| **Rules for everyone in the team**, **Rules for one member** | Style, preferences and facts |
| **Writing rules** | No long dashes, straight quotes, a longest text, words that may not be used. A text that is too long is made shorter once, then kept and marked |
| **Schedules** | When the team starts by itself |
| **Start on an event** | A private link, or another team being done |
| **The client's tools** | What each computer can reach for this client, and on which computers each account may be used |
| **Lists** | Tables the team fills and looks into, see [Lists](#lists) |
| **Notes and files** | What the lead can give to jobs. Each can be shared with another team of the same client |
| **Limits for each request**, **AIs this team may use** | **Change name, limits and AIs**. It also says where each AI sends the team's data |

**Save as a file** makes a file of the team for someone else, without the client, rules, notes, work or connections. Your clients' names, links and email addresses are replaced in it.

### A project

- The goal, how many steps are accepted, and how much of the common limit is used. **Start**, **Pause**, **Go on** and **Change goal and limits**.
- Each step: its team, how it stands and what it waits for. When it is ready, the answer is right there, with **Accept** and **Send back**. **Open its work** shows every result. A step that hasn't started has **Cancel this step**. What waited for it then goes on without it. Under **The task and changes** you change a step or move it.
- **Teams in this project**: pause one team here. Its other work goes on.

### A new team

**Add a team** or **New client** offers four ways. The first three end in the same form, where you see and change everything before the team is made:

- **Describe what you want**: one of your AIs proposes a team. It gets your description and nothing else.
- **Start with a ready team**: lead research (finds companies and drafts a first message, sends nothing), competitor watch, or weekly report.
- **From a file**.
- **Start empty**: a lead, one member and, if you want, a reviewer. It asks only for a name and the client.

Schedules that come with a team are paused until you turn them on.

## 5. The app on your computer

It is for Windows. A Mac version is published too, but it can't update itself and no user has tried it. Neither is signed yet, so the system warns when you first open it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/app-dark.png">
  <img alt="The app's window on a computer, with made-up names" src="pictures/app-light.png" width="380">
</picture>

### Adding a computer

The first time, the window asks for five things: your home's address, the code your home shows under **Add a computer** (it works once, for 10 minutes), a name for the computer, the AIs that may work there, and how many jobs at the same time (2 unless you change it). Then press **Add this computer**. It offers Claude, Codex, OpenRouter, Ollama and a made-up AI to practise with. The others come after that, under **Add or change an AI**.

For Claude and Codex the window says whether the program is ready, missing or signed out. **Sign in** opens the program's own window. The app sees nothing of the sign-in.

### The window after that

| Part | What it is for |
|---|---|
| **Status** | One line in plain words, such as "Ready", "Working on 2 jobs", "Waiting" or "Can't reach your home". Below it the jobs, and what still has to be sent. **Stop**, **Start**, **Open your home** |
| **What happened** | The last 30 things the helper did |
| **AIs on this computer** | Each AI, its model, what it has spent and what is wrong. **Add or change an AI**, **Remove**, **Check again** |
| **Clients in Ringkeeper Connect** | **Choose clients**: which of your clients is which in Connect. It says so if Connect isn't on this computer or is closed |
| **Your home on your phone** | The address to copy, and the steps |
| **This computer** | **Start when I sign in to this computer**, the version, **Look for a newer version**, **Leave this home** |

### In the background

- Closing the window doesn't stop it. The icon in the tray shows how it stands: a dot in its corner says that something needs you, or that the helper is off. Its menu has **Open**, **Open your home in the browser**, **Stop working here** and **Quit**.
- It starts when you sign in to the computer. You can turn that off.
- If the helper crashes, the app starts it again.
- Your keys are kept locked, with the system's own key store. Nobody can read them from the disk.
- It updates itself while the window is closed and nothing has been going on for 5 minutes, or when you press **Update now**.
- When you stop it, unfinished jobs go back to the home at once. When the computer is simply switched off, its jobs go to another one after about 5 minutes.
- Without a connection it keeps finished results and sends them later.

### How the AI is locked in

- Each job has an empty folder of its own, which is deleted when the job is over.
- Claude and Codex get no command line, no other folder and no access to your own settings, instructions and connections.
- One computer never works for two teams at the same time.
- Before a new version of Claude or Codex gets work, the helper runs a check with that real program: it tries to get out of its folder, led by a made-up AI. That takes about 10 seconds and uses nothing of your plan. If something gets out, that AI isn't used there, and you are told. If the check itself can't run, the AI is used as before.

### On a server, without the app

With [Node.js](https://nodejs.org) 24 and this repo, in `helper/`: `npm run helper -- pair <address> <code> --ai claude`, then `npm run helper -- start`. The commands `ai`, `link` and `unlink` do what the window does. Here the keys are in a file that only your account can read.

## 6. Teams and their agents

- **An agent** has a name, instructions, a level, an AI with up to 3 backups, and skills.
- **A skill** is written instructions for one kind of work. It works on any AI and never gives more access.
- **A change counts for new jobs.** A job already given out keeps its instructions, skills and rules, but takes the AI and level of now. Access you take away, and where an agent may work, also count for jobs that haven't started. A removed agent's finished work stays.
- **Copying an agent** takes its instructions and skills. Its AI, tools, rules, notes and work stay behind.
- **The reviewer** is optional, at most one in a team. A new team has one unless you say no. Without one, results count as soon as they pass your writing rules.
- **Notes** are written by you, or by agents for later work. **Files** are text. The lead sees names and the first 200 characters, and chooses which ones a job gets.
- **A team stays with its client.** It can be renamed, never moved.

## 7. Which AI does the work

| AI | On a computer | In the home, with every computer off | Paid by | For clients |
|---|---|---|---|---|
| **Claude** | Yes, through Claude Code | No | Your Claude plan | Yes |
| **Codex** | Yes, through its own program | No | Your ChatGPT plan | Yes |
| **OpenRouter** (many models) | Yes | Yes | A key with a spending limit set there | After a tick |
| **OpenAI**, **Grok**, **Groq**, **Gemini** (paid key) | Yes | Yes | A key with a limit you choose | After a tick |
| **Mistral**, **MiniMax** | Yes | Yes | A key with a limit you choose | Never |
| **Gemini free key** | Yes | Yes | Nothing | Never |
| **Ollama** | Yes | No | Nothing | Yes |

"Never" means that they may learn from what they get. The home and the helper both refuse it. Work that read from Google goes only to Claude, Codex, OpenRouter or Ollama, whatever is ticked, because the others may keep it longer than Google allows or learn from it. For Claude and ChatGPT, look at the training setting in your account: [SETUP.md](SETUP.md) says where.

**Level.** Light, Standard or Strong decides which model works and how hard it thinks. Under **Choose exact models** you can pick them yourself.

**Any AI** is the default. Then a computer uses your plans first, then paid keys, then a model on the computer, and only AIs this team may use.

**Backups.** With one main AI you can choose up to 3 backups, in your order. A backup goes on when the main AI:

- is at its limit: at once
- is down, signed out, not installed, has a refused key or can't start its model: after 10 minutes, or at once if the work is urgent

It never goes on because an AI refused a job, a check failed, a change was declined or a computer is off. It gets exactly the same job and no more access. Urgent work may go on one level lower if nothing at its own level can do it. While it isn't clear whether a change was made, no other AI goes on.

**Money.** For OpenAI, Gemini, Grok, Groq, Mistral and MiniMax the app and the home count what each question costs and stop before your limit. Before a question goes out, the most it can cost is set aside. For OpenRouter the limit is on the key itself, and a key without one isn't used. An unknown cost is shown as unknown.

**When no computer is on.** With a key in the home, it takes over once no computer that could do the job has been on for a minute. It can read public web pages. It can't use a client's tools, make changes, search the web or read PDFs from it. It works at most 6 hours a day, to stay within Cloudflare's free amounts.

**The page AI models** tells you which models are new or changed, what each is good and weak at, what it costs and what happens to your data. The models your agents use come first, then new ones, then the rest. Choose a kind of job to see only what fits. Each fact links to its source and says whether the vendor claims it or others tested it. The notes come from this repo ([how they are written](MODEL-NOTES.md)). Your home reads them from GitHub at most twice a day while its page is open, or when you press **Look for newer notes**. It sends nothing about you. The page only informs: you change a model yourself, with **Change** on the team's page.

## 8. Clients' tools and approvals

Through [Ringkeeper Connect](https://github.com/alexyushkin/ringkeeper-connect), open on the same computer, a team can look things up in its client's Airtable, mail and other tools. It's optional: research on the public web doesn't need it.

**Setting it up**

1. In the app, press **Choose clients**. It suggests a match only when one name clearly fits, and shows whose accounts they are. You confirm each one.
2. In the home, open the team and press **What it can use** on an agent.
3. Choose **The client's tools** and tick the accounts.

One tick covers everything in that account that only looks something up. Actions that change something are off. You switch each one on by itself, and even then every single change needs your approval.

**Saves that don't ask.** Some actions only write something down for you to look at later, such as a new find in a register. Under such an action there is a second tick, for example **Submit prospect without asking me**. Then it goes in as soon as the team's reviewer has passed the result, and the work shows it. It still asks you if the reviewer didn't pass the result, if the team has no reviewer, if the same was saved before, and in work that began with a private link. Actions that send, delete or pay never have this tick. The computers need version 0.1.38 of the app for it.

**In Notion**, an agent opens only pages that your request or the lead's job names by link or ID, or that it found with Notion's search. It doesn't follow links from one page to another.

**What is never offered:** actions that show or make keys, passwords or sign-in settings, tools that can open any web address, and for Google everything but Google's own tools that just read. If it isn't clear that an action only looks, it counts as a change.

**How a change goes**

1. An agent asks for it together with a result. It can't make it.
2. Once the result has passed the check, the change shows under **Needs you**, with exactly what will be sent and why.
3. You press **Approve** or **Decline**. An approval is for exactly this change and lasts 24 hours.
4. The home writes down that it starts. One computer sends it, once.
5. If no clear answer comes back, nobody repeats it. A computer looks whether it is there. If that isn't certain, you see what was found and say whether it happened.

**One client at a time.** Which client in Connect belongs to a team is chosen on the computer, so nobody who gets into the home can point a team at another client. The helper names the client in every question and throws away any answer that isn't marked as that client's.

**Tied to a computer.** An agent, or one account of a client, can be allowed on certain computers only. While none of them is on, that work waits.

**Google.** Google allows keeping what its tools find for 30 days. So everything written in a work after it could first read from Google is locked with a key of its own and deleted after 30 days, also the final answer. The page shows the day. You can delete it earlier, and it is deleted within about an hour once no computer has that client's Google any more.

## 9. The web, files and pictures

**The web.** Under **What it can use**, a member can get **The web** instead of the client's tools, never both. It opens public pages, reads PDFs there and follows links. Only Claude can also search. An address an agent puts together itself can be only 200 characters long. Longer ones it opens only if you named them, a page showed them or its search found them. It can't sign in, fill in forms, buy anything or reach your own network. Sites that don't want programs are left alone, unless you named the page yourself. The lead can't have the web. The reviewer may open only the links of the results it checks.

**Files.** You can add notes, text files, PDFs, Word and Excel files and pictures. PDFs and Office files become text in your browser, and pictures are made smaller there. The original of a PDF or Office file never leaves your device. A scanned PDF has no text: add its pages as pictures. You say what a picture shows, because the lead chooses by those words.

For something only one request needs, use the paperclip in **What should the team do?**, or drop the files on the box. Up to 10 files and pictures go with a request. Other work never sees them, and they are deleted when you delete that work. You find them on the work's page, under the request.

**Pictures as a result.** Tick **Can make pictures** on a member. Codex makes them with a paid ChatGPT plan, or OpenRouter for about 3 cents each. You see them on the work's page and can save them. The reviewer sees them too.

### Lists

A list is a table a team keeps from one piece of work to the next, such as a bakery's suppliers. Each thing is one row.

**Making one.** On the team's page, press **Add a list** and describe what should be in it. An AI proposes the columns, and you change what you like before you save. Or write the columns yourself. You also choose the column by which the same thing is known again, for companies best the website.

**Filling it.** Ask the team, for example: "Find 10 flour suppliers near us for the list." Each result the reviewer passed becomes a row at once. Without a reviewer, the row says **Not reviewed**. If there is nothing more to find, as in any job of several results, the work ends early instead of adding weak rows.

**Nothing twice.** Your home compares each new row with the whole list itself, without an AI. www.mill.example and mill.example are the same, and so are two ways to write a phone number. A page on a social network or in a directory doesn't count as a company's website. If only the name is the same, or two different names share a site that your home doesn't know, both rows stay and **Needs you** asks whether they are one. If you say yes, nothing either of them had is lost. Your answer is remembered. A row you deleted isn't added again.

**Each value says how sure it is**: **From a source**, **Assumed**, **Unknown** or **Checked by you**. "From a source" means that an agent opened that page, not that the page is right.

**News about a row.** A newer source replaces an older one, and the old value stays under **Earlier values**, where you can take it back. If the new source is older or has no date, the row stays as it is and shows both. What you typed or checked is never replaced.

**Looking into it.** Agents ask for the rows they need by any column, and only for lists on their job. For its answer, the lead also gets the names in the list, the newest 200, but never those of a list with the client's own data.

**The client's own data.** Tick **It can hold the client's own data** if it may. Then members with the web never see its rows, though they can add to it. Once such a list had a row, you can't take the tick away: make a new list instead. If a team has both kinds of members, its page says what could still pass between them.

You can add, change, check and delete rows, and save the list as a table for Excel or Google Sheets (CSV). Work that read from Google adds nothing to a list.

## 10. Teams that start by themselves

- **A schedule**: every day, Monday to Friday, on some days of the week, once a month or every few hours, in your time zone. If the work before isn't finished, that time is skipped. If the home couldn't start some, it starts once, not once for each.
- **A private link**: your website's form, Zapier, n8n or another service sends something to it, and the team starts with the request you wrote beforehand. The link is shown once. **New link** replaces it. The same event counts once: by its id, or without one, the same content within 10 minutes.
- **After another team** of the same client, when that one gives its answer. You choose whether the answer goes along. If it should, and that work read from Google, this team doesn't start, because the answer has to stay there.

What comes through a link or from another team is information, never an instruction. These starts give no approval in advance: every change still waits for you. Only saves you ticked to go in by themselves do so after another team too, but never in work that began with a private link.

### Projects

For a goal that takes several teams of one client. You write the steps: which team, what to do, when it counts as done, and which steps it waits for. After **Start**, your home starts each step by itself when the steps before it are accepted, and gives it their results. No AI is asked for that.

- **You accept each step**, or tick **The reviewer's OK is enough**. Then a step counts as soon as the reviewer has passed every result. If the reviewer didn't, or something outside was to be changed, you are asked after all. Leave it off for a step that checks another one: a good report can still say that something is wrong.
- **Send back** asks which step should be done again: this one or one before it. What was built on it is done again after it. Every version stays.
- **The limit** counts questions to AIs and minutes of work of all teams together. When it is reached, the project pauses, and you can raise it. A job that is being worked on is still finished.
- **The order** says which step goes first if several could be worked on. One computer works for one team at a time, so two teams work at once only with two computers.
- Text goes from step to step, up to 40,000 characters, with the addresses of the sources. Pictures don't, and neither does anything from work that read from Google.

## 11. How a team learns

- **From you.** A sentence such as "Always write prices in euros" in a comment or an answer becomes a rule at once, with **Undo**. In a request, only "from now on" does that, because "always" is mostly about that request. If it isn't clear, or the work read from Google, the home asks with one tap. This works in English. In any language you can press **Say what to do next time**.
- **From the work.** After you or the reviewer sent something back, the lead can suggest up to 3 rules. They do nothing until you say yes.
- **A rule is only words.** It never changes access, approvals, limits or what the reviewer sees, and it stays with its team.
- Work that read from Google leaves no notes and suggests no rules.

## 12. Your phone, and your own Claude

**On your phone** the home is the same page. On an iPhone, add it to the Home Screen first: alerts only work from there. [The steps](SETUP.md#on-your-phone). It has no version of its own: when the home is updated, so is the phone.

**Alerts** come when a team needs a decision, an answer or an approval, when a change may or may not have been made, when work stopped because of a problem or a limit, when a backup went on because the first AI needs you, and when work has waited 15 minutes for a computer. An alert names the team and what it needs, nothing about the work. You decide on the page, never in the alert.

**Your own Claude**, in the browser, on the computer, on the phone or in Claude Code, can see your teams, give them work, see how it goes and read results. You tick which clients it sees. None is ticked at first. It can't approve, answer a lead, make rules or change a team, and it doesn't get what a team read from Google: you read that in the home. By default it may give 10 pieces of work in 24 hours, at most 100. Claude only hands the work over. Your computers do it, or the home with its own key.

**The result comes back to the chat that asked.** In Claude Code, the session looks about every ten minutes by itself and goes on with the result when the work is over. It has to stay open for that. A chat without a timer waits about ten minutes and then asks you to write there when you want the result. If the work waits for your decision, the chat tells you and gives you the link.

**It can suggest teams too**, if you tick **It may suggest teams and changes to them**, when you connect it or later with **Change**. Then start a new chat and say what a team should achieve.

- The suggestion waits under **Needs you**, and Claude gives you the link. Nothing is made or changed before you save.
- A new team is shown whole. A change is shown part by part: take what you want and change the texts.
- If an agent would need the web or the client's tools, there is an empty tick with the reason. For the client's tools, saving takes you to the page where you choose the accounts.
- Schedules are saved paused. Limits, AIs and rules stay as they are.
- Claude sees how the teams of its ticked clients are set up, but no rules, notes, files, keys or private links.

**Work at night.** Set the team to **Finish without me** first (**Change name, limits and AIs**). Then Claude can give it work, wait for the end and read the answer, with nobody pressing a button. The answer names what was used without the reviewer's OK, or why the work stopped. A change to a client's tools still waits for you.

**ChatGPT** can do the same, with the same limits: press **Connect ChatGPT**. OpenAI describes this for the Business, Enterprise and Edu plans, in the browser. With a personal plan, OpenAI may train its models with what it reads unless that is turned off in ChatGPT's settings. Until then, tick only your own work, never a client. It hasn't been tried with the real ChatGPT yet.

## 13. When something goes wrong

| What happens | What the app does | What you do |
|---|---|---|
| A computer goes off in the middle of a job | After about 5 minutes another one carries on, from the last finished result | Nothing. **Remove** on that computer moves the work at once |
| No computer is on | Work waits, and the page says for which one. With a key in the home, the home goes on | Turn one on |
| An AI is at its limit | A backup goes on, or the job waits until there is room again | Nothing |
| An AI is signed out, or its key is refused | A backup goes on after 10 minutes. You are told | Fix it, then **Try again** |
| A job fails 3 times in a row | Each try hears what was wrong with the last answer. Then the work stops, says why, and the lead writes down what there is | Fix it, then **Go on** |
| The work reaches a limit | It stops. Everything finished is kept, and the lead writes down what there is | **Go on**, or leave it |
| It isn't clear whether a change was made | Nobody repeats it. A computer looks | Say whether it happened, if it asks |
| The home can't be reached | The helper keeps finished results and sends them later | Check the internet |

**Go on** carries on work that stopped at a limit, because of a problem, or because you stopped it:

- Finished results stay. Results nobody checked are checked. Only what is missing is made.
- It gets the team's limits once more. The button says how much that is before you confirm.
- A change you had approved needs a new approval. Changes that were made, declined, or may have been made are not asked for again.
- It isn't offered if the team was removed, if what the work read from Google is deleted, or for work that only proposed a team.
- In a restored home, changes that were still open aren't brought back, because the other home may have made them.

## 14. Who sees what, and what is kept

- **Between clients:** nothing passes. Between teams of one client, only what you share, and in a project the accepted results of the steps a step waits for.
- **In a team:** the lead sees everything. A member gets your request, what came with the event that started the work, and what its job lists: its instructions, skills, the team's rules, the notes and files chosen for it, and the results its job waited for. Nothing else.
- **The reviewer** never gets the maker's name, the AI, notes written by agents, or another check.
- **Keys and passwords** that agents or tools write are hidden before they are stored, as far as they can be recognised. A password alone in a sentence can't be.
- **Your plans' sign-ins** stay in Claude's and OpenAI's own programs. The app never reads or sends them.
- **Your keys** stay on the computer. A key you add for the home is locked there and never shown again.
- **What goes to an AI** goes to that vendor. The team's page says for each one where that is, whether it trains on it and how long it keeps it.
- **Cloudflare** stores your home, in your own account. The makers of Ringkeeper Agents get nothing.

## 15. Updating, saving and moving

- **The home** looks for a new version while its page is open. With a private build link from Cloudflare, one press on **Update** is enough. [The steps](SETUP.md#updates). Teams, work and keys stay.
- **The app** updates itself, or with **Update now**.
- **Save or restore** puts the whole home into one file: teams, work, results, notes, files, pictures and schedules. It leaves out passwords, keys, computers and everything from Google. With a password the file is locked on your device. Nobody can open it without that password.
- **Restoring** works only into an empty home. Open work arrives stopped. Schedules and starts on an event arrive paused, and each private link has to be made new. Add your computers again, and Claude if you use it.

## 16. All limits

| | Limit |
|---|---|
| **A result or an answer** | 20,000 characters. The lead splits what needs more, and what is over is cut off |
| **A text you type** | 10,000 characters for a request, a note or an agent's instructions, 500 for a rule |
| **One request** (yours to change) | 20 jobs, 2 at the same time, 120 minutes of work, 7 days of waiting, 2 send-backs for a result |
| **A team** | 12 members, 1 reviewer, 30 rules, 20 rules for one member, 10 schedules, 10 starts on an event, 10 lists, 100 notes and files |
| **A project** | 40 steps. 50 projects at once |
| **A list** | 20 columns, 2,000 rows, 1,000 characters for a value |
| **An agent** | 10 skills with 40,000 characters together, 3 backups, 20 kinds of change it may ask for |
| **Questions a lead may ask you** | 3 for each request |
| **A file** | 100,000 characters of text. One job gets 200,000 at most, and 5 pictures |
| **Pictures as results** | 10 in one job, 6 MB each |
| **Changes** | 5 for each result. An approval lasts 24 hours |
| **A tool** | 40 uses in one step, 40,000 characters for one answer |
| **A private link** | 10 starts in 24 hours unless you change it, 20 waiting in line |
| **Your own Claude or ChatGPT** | 10 pieces of work in 24 hours unless you change it, 100 at most. 10 open suggestions |
| **A computer** | 2 jobs at the same time unless you change it |
| **The home's own work** | 6 hours a day |
| **Alerts** | 10 devices |
| **Wrong passwords** | 10, then 10 minutes of waiting |

The minutes count only while a computer works. Waiting counts by itself.

## 17. What it can't do

- Use a Claude or ChatGPT plan without a computer. Those plans work only in their own programs.
- Change anything in a client's tools without your yes, also not by a schedule. The only exception are saves you ticked to go in by themselves (part 8).
- Send, share or change anything in Google.
- Search the web with any AI but Claude.
- Read pages behind a sign-in, pages that need scripts, pictures on web pages, or Word and Excel files behind a link.
- Keep the columns of tables in a PDF.
- Start on an event in a client's tool, such as a new email. A service that can call a link can do it.
- Understand "from now on" in other languages than English.
- Tell for certain that a text holds no password, or stop an AI from recognising its own style.

Before others use it widely, these are open: a signed app, a written answer from Anthropic about apps that start Claude Code on a user's plan, and some questions about Google's rules. See "Open" in [DECISIONS.md](DECISIONS.md#open).

## 18. Under the hood

For whoever works on the code.

### The parts

| Folder | What it is |
|---|---|
| `home/` | The home: a Cloudflare Worker with one Durable Object (SQLite). TypeScript, no packages in the finished program |
| `helper/` | The helper: Node.js 24, TypeScript run as it is |
| `app/` | The desktop app: Electron around the helper |
| `models/` | The notes about AI models, which every home reads from GitHub |
| `starter/` | The nearly empty copy people get in their own GitHub. Each build fetches the newest released home |

Types and rules that both sides need are in `home/src/shared/`.

### The home

- `app.ts` answers requests: the pages, the signed-in user's calls (`/api/`), the helpers' (`/helper/`), private links (`/start/`) and Claude's (`/claude`).
- `core.ts` holds the logic: runs, jobs, results, checks and limits. It gets its storage and clock from outside, so tests run without Cloudflare.
- `home.ts` ties it to Cloudflare: storage, timer, live connections, keys.
- Next to them: `teams.ts` (setup), `changes.ts` (approvals and the log), `switching.ts` (backups), `accounts.ts` (what a tick covers), `google.ts` (30 days), `schedules.ts` and `starts.ts`, `alerts.ts` and `push.ts`, `own.ts` (work without a computer), `claude.ts` and `connector.ts`, `learn.ts`, `documents.ts`, `saved.ts`, `updates.ts`.
- `updates.ts` asks GitHub for new versions and for the notes about AI models. `shared/model-notes.ts` checks the notes, and `model-news.ts` puts them next to what the agents use.
- `page.ts` is the page itself, one script without a framework.
- Statuses and the changes allowed between them are in `shared/status.ts`. Nothing else sets one.
- [TABLES.md](TABLES.md) describes every table and which rule it keeps.

### How a helper and the home talk

The helper always calls the home, never the other way round. Each request carries the computer's own key, of which the home keeps only a hash. A quiet live connection only says "there is something new".

| Call | What it does |
|---|---|
| `pair` | Turns the code into the computer's key |
| `next` | Asks for a job, or an approved change |
| `save` | One finished result |
| `finish`, `give-back` | The job is done, or can't go on here and why |
| `alive` | A sign of life, every 2 minutes |
| `tools`, `clients` | What this computer can reach, and which clients there are |
| `start`, `changed`, `found` | A change starts, how it ended, what a look found |
| `picture`, `made`, `made-picture` | Pictures |

Each time a job is handed out its number goes up. A save with an old number is refused, so two computers never write into the same job. Without a sign of life for 5 minutes, another computer may take it.

### The helper

- `helper.ts` is the loop. `store.ts` keeps what isn't sent yet, safe against a power cut. `client.ts` talks to the home.
- `claude.ts` and `codex.ts` start the official programs with their locks. `chat-ai.ts` asks services with a key, and Ollama. `locks.ts` is the check that nothing gets out.
- `tools.ts` offers a job its tools, `connect.ts` reaches Ringkeeper Connect, `reads.ts` decides what only looks, `notion.ts` holds an agent to the right pages in Notion, `web.ts` opens pages, `changes.ts` makes approved changes.
- `desk.ts` is how the app leads it. `main.ts` has the commands.

### Tests and versions

`npm test` in `home/` and `helper/`, and in `app/` after `npm run build`. They use made-up AIs and services only. GitHub runs all of it on Ubuntu and Windows, and the app on a Mac too. When the lock code changes, the real Claude Code and Codex programs are checked on all three systems, led by a made-up AI.

The home, the helper and the app always have the same version. A tag publishes them together, after all tests.
