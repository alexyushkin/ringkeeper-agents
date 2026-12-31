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

Later that day, after testing M1:

- **Only work counts toward the minutes limit.** Time without a computer, or with an AI out of capacity, is waiting. Waiting has its own limit, 7 days in total by default.
- **An AI that is signed out, missing or has a refused key is the computer's problem, not the job's.** That computer gets no more jobs for that AI until it's fixed, and it isn't one of the 3 failures. Another computer takes over, or the job waits and the user is told what to fix.
- **A job that failed on one computer goes to a different one first**, if there is one.

**M2, approved the same day**, with made-up AIs only and nothing on Cloudflare. Six parts, each its own pull request:

1. Teams you can set up: clients, teams and agents, with instructions, skills, team rules, limits, and a main and backup AI.
2. Jobs in order and side by side. A computer can use several AIs and do several jobs at once, 2 per run by default.
3. The reviewer, send-backs, versions, and the rules that code checks.
4. The backup AI, all limits, questions to the user, and editing a result.
5. Notes, files, and sharing them between teams of the same client.
6. The whole scenario, and one real run after the owner's OK.

With these choices:

- **A result that still fails after 2 send-backs** waits for the user to accept it, edit it, send it back with a comment or drop it. Other jobs go on. The final answer waits.
- **A result that gives away who made it**, such as "I checked this on Claude", goes back for rewording before the reviewer sees it. Claude as a topic is fine.
- **Files are text only in M2.** Codex can't open files with its current lock, so the text goes into the question. PDFs and pictures came with M3.
- **Reading the web comes in M3**, with its own safety check. M2's work stays made up.
- **An API key and a local model come in M5.**

**M3, approved the same day**, with made-up AIs and services only. Six parts, each its own pull request:

1. Tools for the AI: only those on the job's list, with the lock checks repeated.
2. Connect, with one client per team on each computer, and each agent's own tools. Reading only.
3. Approvals and the action log.
4. Changes that may have gone through.
5. Web pages, PDFs and pictures.
6. Google's rules, and the whole scenario. A real run comes after that, with its own OK.

With these choices:

- **A change that may have gone through** is settled by the helper only when it finds an exact match, such as the same record number. Otherwise the user sees what was found and presses "It happened" or "It didn't".
- **An agent has a client's tools or the web, never both.** A web page could talk it into putting client data into an address it opens. The lead can still pass text from one to the other, so this makes it less likely, not impossible.
- **An approval that isn't used within 24 hours** no longer counts, and the user is asked again.
- **Google's tools stay blocked until part 6**, and then only read.
- **Connect isn't changed for M3**, unlike the plan from step 0. So deletes for a client with Connect's default setting are also asked on that computer's screen, and Google's sends and shares stay off.
- **The logo and icons come from `brand/`** and are never redrawn or recolored. `home/public` has exact copies of what a browser needs, and a test compares them. The ring always stays, also in small icons, as the owner asked: the name is Ringkeeper. So the files without it (`favicon.*`, and the sizes up to 48 px in `app.ico`) aren't used. `app.icns` is the Mac app's icon. The Windows app's is made from the 1024 px file (`app/icons/make.py`), which takes the small sizes from the files with the ring.

**M4, approved the same day**, with made-up AIs only. Six parts, each its own pull request:

1. Schedules: daily, Monday to Friday, weekly, monthly or every few hours, in the user's time zone, with a pause switch.
2. Alerts on the phone, sent by the home itself, with no extra account. One alert for each problem, also for work that has waited 15 minutes for a computer.
3. Learning from the user: a standing rule the user states is saved at once, with "Learned: ..." and Undo.
4. Lessons from agents: suggestions only, until the user accepts them.
5. Teams as files, and from a description. Three starter teams. A team that comes from a file has its schedules paused.
6. All of M4 in one test.

With these choices:

- **Missed times are made up for by one start**, not one for each. If the work before isn't finished, that time is skipped, and the page says so.
- **Scheduled work gets no approval in advance.** Every change still asks, apart from the saves of December 30, 2026 (below).
- **An alert names the team and what it needs, nothing more**, because it shows on a locked phone. Approving happens on the page, never in the alert.
- **Clear words such as "always" or "from now on" make a comment a rule.** If it isn't clear, the home asks, with one tap to answer. No AI decides it.
- **Work that read from Google suggests no lessons.** They would outlast the 30 days.
- **Alerts can't be tried on a real phone** until the home is in the owner's Cloudflare account, which needs the owner's OK.

**The order after 0.1.6, decided on December 25, 2026, and replaced below.** The switch, the change in Connect and the other AIs are done. Each real test still needs the owner's OK, with the number of questions stated first.

1. A real account with one tick, only looking: Notion, in the owner's own account.
2. One real switch to a backup, on a harmless job. It is the newest and riskiest part, and it has only run with made-up AIs.
3. Connect says whether an action looks or changes, in Connect's own repo. Every client account depends on it, and guessing means extra approvals.
4. One other person sets everything up from zero, without the owner's help. Every place they get stuck is written down and fixed.
5. OpenRouter for real. It is built, so it is proven before more is built.
6. More AIs, as separate versions:
   - First the allowed AIs for each client and the spending limit. A new AI is off for every client.
   - Then one connector for services in the OpenAI format, with MiniMax and Gemini. The owner's MiniMax key is only for own projects and practice. Gemini is tested for real with a free key and made-up data, not only with stand-ins.
   - Gemini's paid key stays off until the owner allows it for a client. It is never used for work that read from Google Workspace: we delete that after 30 days, and Gemini would keep it for 55. Google's rules are checked before that is ever changed.
   - Then pictures. One is tried with Codex first. If it doesn't work without a window on Windows, the work stops there and the owner hears it.
   - Then keys for ChatGPT's models, Gemini, Grok and MiniMax in the home itself, which the owner asked for on December 25, 2026: with every computer off, the agents should still work.
   - Grok's program stays out. It can't be locked to one folder on Windows, and that breaks our own rule.

**The order after 0.1.16, decided on December 26, 2026.** It takes the place of what was left of the order above. Before each real test the owner hears the number of questions and says yes.

1. **The Notion try**, only looking, in the owner's own account. It was agreed before, and every client account depends on the same way in. It passed the same day, with 4 questions.
2. **A real pilot with what 0.1.16 has**, in the owner's own home. What it looks for and its rules stay in that team's instructions, never in this repo. A lead, a researcher with the web on Claude, and a reviewer: at most 30 questions, public sources only, nobody is contacted, nothing goes into another tool, and the owner checks every result by hand. No real AI has searched or read the web for a team yet, so this comes before more is built on it.
   It ran the same day: 16 questions, and 8 of 9 results held. What went wrong: better proof that was found later didn't reach its result, long addresses that a search returned couldn't be opened, the number that was asked for was filled up with weak results, and many loose notes were written that belong in a table.
3. **Lists, as one version.** A team keeps notes from one run to the next, but no table. So every run starts from nothing, may find the same things again, and leaves a text instead of rows. Built in 0.1.18.
4. **The pilot again on a schedule, for three days, with a list.** It passes if there are no duplicates, no finished work is repeated, and at least 9 of 10 rows the owner checks are right.
5. **Then the next feature is proposed from what went wrong**: fixed steps the lead can't skip, a goal with progress, or search without Claude. Each only if the pilot shows the need.

   One is agreed already and comes after the pilot and lists: comparing and switching models, below.

**Not now:** running code, permanent work folders, browser control, direct access to databases. A dashboard stood here until the owner ordered projects on December 28, 2026 (below). A wizard that designs whole teams stood here too, until the owner asked on December 27, 2026 for teams suggested by the user's own AI app (below). The box that proposes a team from a description has been there since M4. It stays as it is.

**No approvals in advance.** Every change in a client's tools waits for a yes of its own, on a schedule too.

**Saves without a question, ordered by the owner on December 30, 2026.** This takes back a part of the line above. Work on a schedule found things every day, and each one waited for a tap before it reached the place where the owner looks at finds anyway. So a member's save can be ticked to go in by itself:

- **Only saves on a fixed list in the helper** (`stored.ts`): each only writes something down for the user's own review, and somebody looked at it field by field. There are four now. Its own server also has to mark it as deleting nothing and reaching nothing outside. Sending, deleting, paying and approving can't be ticked. A new one is added when a real team needs it, one at a time.
- **Off at first, for each member and each save.** No AI app, team file or saved home can switch it on. A copied agent doesn't have it.
- **Only after the reviewer passed that very version.** Without a reviewer, with a result you accepted yourself, or with one that is used without the reviewer's OK, you are asked as before.
- **You are also asked** if exactly the same was made or asked for before, if no computer could make it within 24 hours, if you took the tick away meanwhile, and in all work that began with a private link, also by way of another team: somebody else wrote what came through it.
- **The rest stays as it was.** One computer makes it once, nobody repeats one that may have gone through, and every save shows in its work, with a note that you weren't asked.

**Lists, as the owner decided them on December 26, 2026:**

1. **They work for any subject.** The owner chooses the columns, one row for each thing, and they are suggested from a description. No columns for one trade are built in. Tests use a made-up bakery's suppliers.
2. **Each value has a mark:** "From a source", "Assumed", "Unknown" or "Checked by you". Only the owner sets the last one. Nothing says "confirmed", because the app only knows that a page was opened. The reviewer doesn't see the marks, as with results today.
3. **Code finds duplicates by one chosen column, not an AI**, and cleans values up first. A company's website: only the domain, without www. Phone numbers: digits only, with the same country code, and the list has one country. Names: without capitals, extra spaces and endings such as Inc or LLC. The value is shown as it was found. A page on a social network or in a directory doesn't count as a company's website.
4. **If only the name matches, or the column is empty, nothing is merged.** Both rows are saved and marked, and the question waits under "Needs you". The answer is remembered.
5. **A new fact updates its row.** A newer value from a source may replace an older one from a source, or an assumed one. An assumed value never replaces one from a source. If the new source is older or has no date, the current value stays and the owner sees both. Nothing replaces what the owner typed or checked.
6. **Old values stay in the history** with their source and date, and the owner can undo a change. A deleted row isn't added again.
7. **Agents can ask for rows by any column.** The home filters, sends only the rows that match, up to a limit, and says how many more there are. The job lists which lists its member may ask, and the home checks that at every question.
8. **A job that adds rows gets only the part of the duplicate column that fits it**, up to a limit. Code still checks every new row against the whole list before saving.
9. **A row is saved once the reviewer passed it**, without a yes for each one. Changes in a client's tools still need one every time. A finished row isn't made again after a stop or a switch to a backup.
10. **A member with the web never gets client results, notes or lists.** A job that had client data saves only to client lists. A team with both kinds of members gets a warning on its page: the lead could still pass client data on in its own words.

Work that read from Google saves nothing to a list. Text in a row is information, never an instruction. The owner can see, edit, delete and export rows as CSV. A team's file has the columns, never the rows.

**Tests, at least:** the same company with and without www, two companies with the same name, a row with no website, the same update arriving twice, an older source arriving after a newer one, and a stop halfway through a list. Also two companies on the same social network, a deleted row that is found again, and a member with the web that asks for a client list.

**What the code doesn't have yet for this.** Found before building, and agreed by the owner:

- **No source has a date of its own.** The app only knows when a page was read, so rule 5 can't tell which source is older. The helper takes the date from the page where it has one. The same page read again later counts as newer. Any other page without a date changes nothing, and the owner sees both.
- **Three more ways lead client data to a member with the web**, besides results, notes and lists: the request itself, what came with an event, and another team's answer that started the work. Another team's answer isn't given to such a member if that team had client data, or if that isn't clear. The request and events still are, because the work is often about them, and the warning in rule 10 names them.
- **Nothing says yet which notes came from client data.** New ones are marked. An older note an agent wrote counts as client data if its team has the client's tools. What the owner adds can still be given to any member, as today.
- **A job always makes as many results as the lead asked for.** That pushes an agent to fill a list with weak rows. A result may say that nothing more was found, and that makes no row. Since 0.1.41 that holds for every job of several results, not only for lists. In real work a lead planned five results for a job that waited for a search, the search found one thing, and the reviewer twice asked the member to take out the four empty ones, which nobody can do. If the reviewer doesn't believe it, the job is as long as before. The lead is also told that a reviewer checks everything, so that it plans no job only for checking.
- **For its answer, the lead gets the names in the team's lists**, the newest 200 of each. Before, only the member who fills a list was told them, and a real lead named four companies as finds for later that had been in the list for days. Not before the first job, since nobody needs them then, and never those of a list with the client's own data.
- **A team without a reviewer** has nobody to pass a row. The home's own checks count, as for results today, and the row is marked "Not reviewed", so the owner can filter for it.
- **Notes are saved when a whole job is done.** Rows can't wait for that, or a stop would hold back the ones that passed. Each row is saved when it passes.
- **The history says which action was used and how often, not on what.** So nobody can see there which page of a client's tool was opened. In Notion the helper holds an agent to pages that were named or found, since 0.1.17.

**Chosen while building them:**

- **For work without the web, a source has no day.** The helper never opened that page, so what the AI says about it can't settle which value is newer.
- **A job that has been told to fill a list makes one row with each result.** It can name more rows, but those only update what is there. So the number of results stays what the reviewer checks.
- **If a row or its first column is missing, the result goes back by itself**, before the reviewer sees it.
- **When two rows become one, the first one stays.** What only the second one had is added. Where both have something, what the user typed or checked counts most, and otherwise the rules for news decide. The value that doesn't count stays visible in the row. Both are known again later, by the website and the name of either.
- **The lead's plan is refused as a whole** if one job would mix the web with the client's data, and the lead hears why with its next try.
- **A list that holds the client's data stays closed to the web once it had a row**, also if all rows were deleted. The names and websites of deleted rows are kept, so they aren't added again, and agents with the web would hear them. The user makes a new list instead.
- **If the user closes a list while work is under way**, every job that gets something of it from then on counts as having the client's data, and so do the jobs after it.
- **The same website isn't always the same company.** A site that lists many, such as a directory, isn't one company's website. For one the home doesn't know, two rows with different names and addresses inside the site stay two, and the user is asked.
- **A deleted row that had only a name** doesn't keep out one of the same name that has a website: nobody can tell that it's the same.
- **Without a reviewer, a row is saved as soon as the home's own checks pass**, not when the whole job is done.
- **"Nothing more to find" can be sent back** like any result. The job is then as long again as it was.
- **A link is passed on from a list only if code opened that page.** Otherwise an address an AI made up could be opened by way of a list.
- **A row is saved in the same moment as the reviewer's yes**, so a stop can't fall between the two.

**Comparing and switching models, for later.** The owner decided this on December 26, 2026. It comes after the pilot and lists, and isn't built yet. It is a part of Ringkeeper Agents and no tool of its own.

- **Compare:** the owner picks finished jobs they checked by hand, and has them made again with another model or level, from the same inputs and saved sources. Nothing is changed or sent anywhere, and the original results stay.
- **The owner's checked answers count first:** what was right, wrong or missed. A reviewer may help, but isn't told which model made what.
- **At least 20 jobs of the same kind** before anything is recommended. Fewer are only a hint, and the page says so.
- **It shows quality, time, and the cost**, in dollars for keys or as a share of use for plans. Unknown stays unknown.
- **Client jobs go only to AIs that client already allows.** A cheaper price never changes that.
- **Before a comparison** it shows how many questions it needs and the most it can cost, and waits for the owner's yes.
- **Switching needs the owner's approval:** all teams, chosen teams, or all except some. Agents whose model the owner picked keep it, unless the owner includes them. It uses the table of levels, not a second system.
- **After a switch, one press goes back.** If more results are sent back than before, the owner is told.
- **Models are never switched automatically.**

What it will need is kept from now on, for each result: the model, the effort, the time, the use, whether it was sent back, and what the owner corrected. Time and use are kept since 0.1.19, one line of numbers for each question, also for one that failed. Since then each value in a list also remembers which result brought it. So when the owner corrects, checks or deletes something in a list, it counts for the right model.

**What isn't kept yet**, and has to be settled before it is built:

- What was on a web page, or what a client's tool answered. Only the link or the tool's name and the time are kept, so making a job again would read everything anew.
- Notes, files and lists as they were when a job got them. Only how they are now.
- That the owner checked a result and found nothing to change. Accepting, editing and sending back are kept, and a list's row can be marked as checked.
- How much of a plan a question took. Claude's and Codex's programs only tell the tokens.
- Which model Codex used, if none was chosen for it. Its program doesn't say.
- Anything of deleted work, and the content of work that read from Google after 30 days.

**Notes about AI models.** The owner asked for them on December 27, 2026, before the pilot was over. They only inform. Comparing and switching stay for later, as above.

- **One file in this repo**, `models/notes.json`, read by every home with the look for a new version. So new notes need no new version. A change goes through a pull request the owner merges.
- **The home shows them as text** and checks every field, length and link. A note that doesn't fit is left out. They are kept apart from everything a job is made of, so no agent can get them.
- **What the app knows itself comes first:** whether it can use a model, what a job costs with a key, what happens to the data, and whether an AI may work for clients.
- **"Not stated" is no for clients.** Codex is the exception that follows from the rule above: how long a ChatGPT plan keeps data isn't stated, but the owner may allow Codex for a client. There the page shows the app's rule and says that not everything is stated.
- **A good fit needs a test by others.** With only the vendor's word it is "could work". That is stricter than what was asked for, so that a vendor's claim never looks like proof.
- **If reading them fails, the home doesn't try again by itself for 12 hours.** The user has a button.
- **Claude's version is the one that answered last.** The app only gives Claude's program a short name, such as Sonnet, and that program picks the version. On December 27, 2026 a real home showed 5.6 while 5.5 did the work. Until something answered, the page says that the version isn't known.
- **No note for Gemini yet**, because it isn't in the table of levels. The page says so if an agent uses it.

**Before other people use it:** the setup by somebody else, a real test with two computers where one is turned off in the middle of a job, a real save and restore into a new home, and an answer on Anthropic's terms. Until then it is called **Windows only**. The app for a Mac isn't signed, can't update itself, and no user has tried it.

## Chosen while building M1

- **One AI call per result.** Each call gets the request, what's done and what to do next. That makes every result a safe stopping point for any AI, but costs more AI use than one long conversation. Look at this again with real AIs.
- **"Any AI" is the default for a member.** The laptop switch only works on a laptop with a different AI if the member isn't tied to one. A member set to one AI waits for a computer that has it, because a backup never steps in only because a computer is off.
- **A silent helper keeps its job for 5 minutes**, and after that until another helper takes it.
- **The home puts a job's result together from what was saved**, not from what the AI says it did.
- **Three failures in a row with nothing saved** stop the run and tell the user. If the answer itself couldn't be used, the next try is told why, also after **Go on**. Real work showed the need: one job got the same question six times and wrote too much each time. Agents are told 15,000, because an AI can't count its own text well, and the lead is told to split what could need more. A longer limit was left out: the reviewer and the lead read every text again. The same work showed that a lead took "sent back" in its feedback for unfinished and gave out three finished results again, so it is told that all of it is settled.
- **Cloudflare's `exports` setting** instead of the older `migrations` the Board uses. Cloudflare recommends it for new projects, and a project can't go back from it.
- **Node's own test tool**, and no other packages in the finished home or helper.
- **A guard program** stops the AI if its helper is killed, so it doesn't go on using a plan.
- **Each job gets its own folder on the helper**, removed when the job is over, so nothing of one team is left for the next. The tables for teams, notes, files, memory and skills are in [TABLES.md](TABLES.md).

- **Work time is counted at each sign of life**, which a helper gives every 2 minutes. So a run can go up to 2 minutes over its limit, but the time after a laptop is closed never counts as work.
- **A computer with a problem is tried again** when the user presses Try again in the home, or when its helper is started again.
- **Claude and Codex run through their own programs, locked down by those programs' own options.** Each question is a new run with no memory of the last one. The options are in `helper/src/claude.ts` and `helper/src/codex.ts`, with the date and version they were checked on.
- **Claude gets five tools**: read, write, edit, find and search files, all kept to the job's folder by its `--restricted` option. No command line and no web.
- **Codex only answers.** Its shell and its code runner are off, and the real model reaches files only through the code runner. So it can't use even its own folder, which no job needs yet. Should that change, a second lock is already in place: a list of allowed folders that holds only the job's folder. On Windows that one needs Codex's newest sandbox, `mxc`. The older one can't block reading, and then Codex refuses every file, which is safe but means it can't use its folder.
- **No web in M1 and M2.** A made-up job doesn't need it, so real AIs are told never to name a source they weren't given. Reading the web comes with its own check that it can't reach this computer or the local network.
- **What the AI was given is checked after each answer.** If a new version of either program adds a tool, the answer isn't used and that computer needs attention.
- **Only a plan sign-in is used.** If Claude or Codex is signed in with a key that is charged per use, the helper doesn't use it. Keys set in the user's window aren't passed on either.
- **Codex isn't used while the user has a personal `AGENTS.md`.** Codex adds that file to everything and has no option against it, so one client's notes could reach another client's team.
- **A provider that is busy for a moment** is treated like a limit that ends in 5 minutes, so it doesn't use up the three failures.
- **What each question used** is noted on the computer, in `ai-use.log`, as numbers only.
- **The lead is told to give the work out**, one result for each thing the user asked for. Real Claude first did all 10 itself, then asked a member for one result holding all 10. Either way nothing is saved until the end. This is only an instruction to the AI: the home can't tell how many results a request needs.
- **A failed job is kept for another computer** as long as that one is busy, and for 2 minutes if it's idle. After that the first computer may try again.

## Chosen while building M2

- **A team stays with its client.** It can be renamed, but never moved: its work, notes and connections belong to one client.
- **The first page shows each client or project with its teams under it.** The client and each team have their own link for a new name, because one link called Rename was taken for the team's.
- **A change counts for jobs given out from then on.** A job already given out keeps its instructions, AI, skills and rules.
- **A removed member only disappears from the pages.** Finished work stays.
- **A deleted team or client takes its schedules, notes, files and lists along.** Finished work stays and can be deleted by itself. A client with such work stays behind it, out of sight, and its name is free again.
- **The place a new home comes with is nothing special to look at.** It is called My own work, holds one team so the home can be used at once, and can be renamed or deleted like any client, since December 28, 2026. It doesn't come back by itself. Only one place at a time is for the user's own work, because some AIs may only do that. While there is none, a new client or project has a tick for it.
- **A copied agent starts with any AI.** Its AI setting isn't copied, only its instructions and skills. A copied lead becomes a member.
- **Copying to another client's team is allowed**, and the page says to look through the instructions first, because they may name the old client.
- **A key typed into instructions, a skill or a rule is refused**, not hidden, so nobody relies on a text with a hole in it.
- **All of an agent's skills go along with every question**, because an AI starts fresh each time. So there are limits: 10 skills and 40,000 characters per agent, 30 rules of 500 characters per team, and 12 members besides the lead.
- **The lead says which jobs must be finished first**, and only jobs earlier in its list count, so jobs can never wait for each other in a circle.
- **A member sees another job's results only if its own job waited for that job.** The lead sees everything.
- **Two jobs of a request at the same time**, on all computers together, unless the team's limit says otherwise (1 to 10). A computer has a limit of its own, `--at-once`, also 2.
- **A computer never works for two teams at the same time**, not even two of the same client. So no AI ever runs while another team's files are on that computer. The home doesn't hand such a job out, and the helper doesn't start one.
- **A job for any AI goes to the AI with the least to do** on that computer. One tied to an AI waits for that AI.
- **Each AI of a computer runs out of capacity by itself.** The others go on.
- **Two jobs at once count once** toward the minutes of work: the limit is about time, not about how much is used.
- **The jobs that have waited longest go first**, whichever team they are for.
- **A reviewer is a third kind of agent**, at most one per team. The first team has one, a new team has one unless you say no, and an older team gets one with a button. Without one, results count as soon as they pass your writing rules.
- **The reviewer checks a whole job at once**, when all its results are made. That is one question for each check, instead of one for each result. A very long job is checked in parts of about 100,000 characters.
- **Only what was sent back is made again**, with the old text and the reason, and only that is checked again. The reviewer then sees its own earlier words, and what you asked for if you sent it back. It also gets the titles of the job's other results, to notice a repeat.
- **The maker's name is also taken out of the request, the job and the rules** when the reviewer gets them.
- **The home checks your writing rules itself, when a result is saved**: long dashes, a longest text and words that may not be used. A result that breaks one goes back before the reviewer is asked. Curly quotes are simply made straight, because that needs no AI. Text in quotes, links and code is never changed and never counts, except toward the length.
- **Too long is not the same as wrong.** Since December 27, 2026 a result over your longest text goes back once, to say the same in fewer words. That doesn't count toward the limit for sending back. If it is still too long, it is kept, marked and checked like any other. A result or an answer over 20,000 characters loses its end, and that is written where it ends. A reviewer's note keeps its first 4,000 characters. The reviewer is told not to send anything back for its length. Before, four results waited for the owner at night only because of their length, and two pieces of work stopped because of a reviewer's note of 2,159 characters.
- **Finish without me** is a choice for each team, off at first, and for each single request. The owner's order of December 27, 2026: work given at night stopped, because a result waited for a decision. With it, a result that is still not right after the last try counts, with the reviewer's last note kept beside it. One that breaks a writing rule counts too. Later jobs start. The home itself writes these results into the final answer, so no AI can leave them out. The lead is told what was wrong with them. A member isn't, because it could pass on to the next check what the reviewer said. Rows of such a result go into a list as not checked.
- **It covers only texts.** A change such a result asks for still waits for the button, and the card says that the result wasn't fine. So work that asks for a change isn't over until you have decided, or until its days of waiting are used up.
- **The lead asks nothing then.** It goes on with the most careful reading and says in the answer what it took for granted. If it asks all the same, the home answers that nobody is there and puts the question into the final answer.
- **The choice isn't in a team's file and no AI app can switch it on.** Whoever takes the team over decides that.
- **Work that stops early ends with an answer**, for every team and for every reason except your own **Stop**. The spec said that a run stops at its limit and reports what it has: this is that report. It takes one more question to the lead's AI, also when the minutes or jobs are used up. It waits at most 30 minutes for an AI. After that, or if that fails three times, the home lists what is finished and what is missing itself. If nothing is finished, or the lead is what failed, the home does it at once and asks no AI. Another team that starts after this one doesn't start then. **Go on** works as before.
- **An AI app can ask for work without the user** with `unattended`, but only from a team the user set to finish alone. Otherwise nothing starts, and it hears why. It can also ask a team that finishes alone to wait for the user this once.
- **The first line of `see_work` is made for a program:** `working`, `done`, `done, some results used without the reviewer's OK`, `stopped, with an answer`, `stopped`, `stopped by the user`, or `waits for you` with the reason. It waits for you only when nobody is working on anything else.
- **`wait_for_work` waits at most two and a half minutes in one call.** Ten in one call isn't possible: Claude's app ends a call after three to four minutes. So it says `working` and is called again. It looks every 30 seconds, so the home can sleep in between and the free daily allowance stays far away. A call counts as one of the 300 questions an hour. A callback would need an address in Claude that doesn't exist.
- **The chat that asked for work brings the result back itself** (the owner's wish of December 30, 2026). The home can't write into a chat. So the answer to `give_work` tells the AI app what to do: look with a timer of its own about every ten minutes, for a day at most, or without one call `wait_for_work` up to four times. It is only a text, no new setting. Whether an app follows it is up to the app.
- **"What your teams learned" shows your own words**, what the rule changes, and that nothing waits for you. When the home worded a writing rule itself, what you really wrote is kept next to it.
- **A text that only points to another message isn't accepted.** On December 27, 2026 the real Claude wrote a full answer as a message and put "The full answer is in the message above" into the field the home keeps. The answer was lost. Now every agent is told that only the field is read, and a short text like that counts as one that couldn't be used. The next try hears why, at most three times. The message itself isn't taken instead, because it can also hold thoughts and plans.
- **Speaking instead of typing** (the owner's wish and choice of December 27, 2026; the spec had voice under "Not now"). Only for "What should the team do?", only text, and it never asks the team by itself.
  - Ringkeeper turns speech into text on the user's own computer, with a program of up to 570 MB. The online app has no such computer, so the user's own Cloudflare account does it (Workers AI, whisper-large-v3-turbo). Nobody installs anything, and it works on a phone with every computer off. The browser's own speech recognition isn't used: it is unreliable in apps on an iPhone's home screen, and Chrome mostly sends the sound to Google.
  - By [Cloudflare's pages](https://developers.cloudflare.com/workers-ai/platform/data-usage/) (December 27, 2026) it keeps no sound and trains nothing with it. An account has [about 214 minutes a day for free](https://developers.cloudflare.com/workers-ai/platform/pricing/), shared with everything else in it. The home takes at most 30 minutes a day, 2 at a time. On the free plan nothing is ever charged.
  - The page sends one plain kind of recording, WAV with 16,000 values a second, because Cloudflare doesn't say which other kinds it takes. The home works out the length from the size.
  - Real speech was tried by the owner on December 27, 2026, and came out right. The buttons with words, Speak and Stop, were not: the microphone is inside the box now, with bars that follow the loudness (the owner's wish).
  - The permission for it comes with an update of the home. If Cloudflare refuses it, the update goes in without it and there is no button.
- **An en dash in a range**, such as 9–17, is fine. With spaces around it, it counts as a long dash.
- **Sent back by the home or by the reviewer counts together** toward the limit, 2 by default and 0 to 5 to choose. If one that you sent back yourself fails again, it comes straight to you.
- **You decide when the job has nothing else to do.** Your own version counts as it is: nobody checks it again. The points of the old version don't move to it, because they belonged to the old text.
- **The lead's final answer is checked for your writing rules too**, but not for length. After 2 tries you get it anyway, with a word about what is wrong.
- **Waiting for your decision is waiting**, so it stops after 7 days like any other. Everything finished is kept.
- **A main AI counts as out** when something is wrong with it on at least one computer, and no computer that is on can use it or is still trying again. Then a backup may take the job, on any computer that has it. A computer that is off doesn't hold the backup back, because it may stay off for days. The reasons are under "Levels, backups and switching".
- **The backup keeps the job it started**, also when the main AI is back. The next job goes to the main AI again.
- **The lead can ask you at most 3 times for each request**, and is told to ask only if the work would go wrong otherwise. The work waits for your answer, and that counts as waiting. You can also let the lead decide.
- **Your answer goes to the lead only.** It writes what matters into the members' jobs, so a member still gets only what its job lists. An answer never approves an action.
- **What a member couldn't settle** goes to the lead with its results. Only the lead asks you.
- **Files that come with one request** (the owner's wish of December 27, 2026) are kept apart from the team's: only that work gets them, they can't be shared or changed, and they are deleted with the work. They sit in the same table with the run's number, so a job lists them like any other file. The lead is told that they came with the request. At most 10. They are read in the browser like the team's files. A picture needs no description here: the request says what it is for.
- **Notes and files belong to one team.** The lead sees their names, lengths and first 200 characters, and chooses which ones each job gets. The member gets the whole text of those and doesn't learn that there are others.
- **Text files only, up to 100,000 characters.** The text goes along with every question of the job, because Codex can't open files with its current lock. So one job gets at most 200,000 characters. The 5 MB from the step 0 report was for files an AI opens itself. PDFs and pictures came with M3.
- **Agents write notes too**, at most 3 short ones for each result. The team gets them when the job is finished, so a result that was sent back or dropped leaves none. The page says who wrote each one. They are facts for later work, never rules: text in a note or file can't make a rule, approve anything or share anything.
- **A team keeps at most 100 notes and files**, and agents can fill only 50 of them. After that new notes from agents aren't kept, and the work page says so.
- **The reviewer gets the files of the job and the notes the user wrote**, so it can compare a result with them. It never gets a note an agent wrote, not even one from another team. The maker's name is taken out of the user's notes, but a file is never changed.
- **A note or file can be named as a source**, without a link. The home accepts only the name of one that the job was given. Any other name, a link that is no web address, or one without a date is left out, and the point that leaned on it counts as assumed. The answer itself is kept, because asking again would only use up more. Real Claude and Codex often name the notes in the job's own text that way (3 of 6 answers on December 25, 2026). The helper let those pass already, but the home refused them in work it does by itself.
- **Sharing is one item with one team of the same client**, by a button. The other team reads it as it is now, also after a change, and can't change it or pass it on. Its AI isn't told which team it came from. Taking it back stops every job that starts later, but a job being worked on at that moment may have read it.
- **Removing a note or file deletes its text.** Removing a team ends everything it shared.
- **The reviewer knows that each point has a label**, checked or assumed, and that it can't see it. So it doesn't ask for one, even if the job does.
- **Under one name, a job keeps only its last note**, because each result is made by itself and can't see what was noted before. Agents are told to note only what later requests need, and no totals.
- **A note an agent wrote is no source for the user.** The lead sees which ones those are, uses them, and names what the results name instead.
- **The history names the AI each time a job starts**, not only when the backup steps in. Before, you could see it only on each result, so not for the lead's planning or the reviewer's checks.
- **You can change any result that passed**, also after the work is over. Work already going on keeps the old text, except a lead's turn: that starts again, which costs one more question to the AI. A result that is being made or checked can't be changed until that is done.
- **You can change the final answer** when the work is done. If you changed a result after it was written, the page says that the answer may still hold the old text.
- **A run that ends early says how much is finished**, and how much of that nobody checked. Since 0.1.16 **Go on** carries it on from there, also after a problem or after you stopped it. Finished results stay, results that weren't checked are checked, and only what is missing is made. It gets the team's limits once more, and the button says how much that is. A change you had approved needs a new approval. Work whose Google content is gone can't go on.
- **A text that says who made it** is found by patterns such as "I checked this on" with the name of an AI, the member or the computer, and only where there is a reviewer. In other languages than English only a signature with the name is noticed.

## Chosen while building M3

- **The helper offers the tools itself**, on this computer only, with a new key for each question. The key isn't on the command line, where other programs could read it. When the question is over, so is the offer. The AI never learns where a tool gets its answer.
- **Only what is on the job's list exists for the AI.** A question to a tool with a field the tool doesn't have, such as a client, is refused before anything runs. The reviewer gets none of the client's tools.
- **Tools only look things up.** A change is never made by the AI. It can only ask the user for one.
- **What a tool returns is information**, and says so each time. Anything that looks like a key is hidden before the AI sees it. If a tool fails, the AI hears that it failed, but not the error's own words, which could hold something private.
- **An answer is cut at 40,000 characters.** Claude Code writes answers over 50,000 to a file outside the job's folder, where a client's data would stay. Its other limit, in tokens, is raised as a precaution. One step can use tools 40 times and get 200,000 characters in total, and each answer may take 45 seconds.
- **Claude with tools runs without `--safe-mode`**, because that also switches off the job's own tools. Two other safeguards take its place: `--restricted`, and switches for the user's own instructions and memory. The lock check plants instructions, skills, agents and connections. With either safeguard alone none of the instructions got in, and without both they did. A job without tools runs exactly as before.
- **Codex hears about tools only with one extra setting.** Otherwise it lists them only in its code runner, which stays off. Without that setting the tools work, but the real AI would never know they exist.

- **Which client in Connect a team works for is chosen on the computer**, with `npm run helper -- link`, once for each client. The home only knows the choice. So nobody who gets into the home can point a team at another client, and neither can an AI.
- **The app may suggest which client is which, and you confirm each one.** It suggests only if one name clearly fits and no other is close, on either side. With "Harbor Bakery" and "Harbor Bakery 2" it suggests nothing, even for the exact name. Nothing is used until you say yes.
- **Next to each client you see whose accounts those are**, by the accounts' own names, such as an email address or the names of its bases. For that the helper asks each service one thing that only looks and needs no details. Not every service says. The answer stays in the app's window: it isn't kept, and neither the home nor an AI gets it.
- **Every question to Connect names that client, and every answer has to be marked as that client's.** Anything else is thrown away. The helper never switches Connect's active client, so your other apps aren't affected.
- **Connect's own messages stay on that computer.** They can name your other clients. The AI and the home get only the client's own data, and plain words when something doesn't work. The one exception is Connect's line about connections that don't work, which it writes for that client.
- **An agent has nothing until you tick it**, on the team's page. A new tick counts for new jobs. Taking one away also counts for jobs that haven't started. A reviewer gets none, and a copied agent starts without any.
- **One tick covers an account**, such as the client's Airtable: everything there that only looks something up. Under it you see each action in plain words and can switch single ones off. Changes don't come with the tick. Each one is switched on by itself, at most 20 for an agent, and still waits for your approval every time.
- **The home remembers what each account could do and tells you what is new**, on the first page, until you press OK. A new action that only looks comes with the tick. A new one that changes something stays off. One that only looked before and may change something now is taken away at once. The other way round it stays off until you switch it on. An account nobody uses makes no news.
- **While something is still starting or a computer is away, nothing counts as gone.** Where two computers say different things about an action, the stricter one counts. A new job gets only what every computer with that account has, so any of them can do it.
- **With more than 20 actions, the AI gets two tools instead: one finds an action by words, the other uses it by name.** What each tool does goes along with every question, so a long list would use up your plan. Nothing else changes: only actions on the job's list work, and the filter and the list of what was used see the action itself. It hasn't been tried with real Claude or Codex yet.
- **Ticks from before 0.1.5 stay as they are**, action by action. When you save that agent's page, they become one tick with the other actions switched off.
- **What only looks is decided from several sides, and the strictest wins.** The name, what the tool says about itself, its fields, its own marks and what Connect takes it for. It only looks if at least two of them say so and none says otherwise. "Gets the messages and marks them as read" is a change. Anything unclear is a change too, which only you can allow. Connect 0.2.29 hands on neither the marks nor its own view, so for now it is the name, the text and the fields. A maker who calls and describes a tool wrongly could still mislead all of them. Tools that run what the AI writes, such as SQL, count as a change.
- **Notion's fetch and search weren't offered at first, by mistake.** Fixed in 0.1.17. A yes/no field with "url" in its name counted as an address, advice on how to fill in a field counted as a change, and a sentence that says what search does not cover counted as Google's. Now a field for yes, no or a number is no address, such advice is left out, and what the tool itself does still counts, also among advice. Tested with Notion's real descriptions. Of 710 real actions of one client, only these two are newly offered.
- **In Notion an agent opens only pages that the request or the lead's job names, or that a search in the same Notion found.** The helper checks that before each question. A page that another page links to, that came with an event or that a search only shows in its text isn't opened. Other addresses, also Notion's own such as `collection://`, aren't taken. The owner tried it on real data: the named page opened, other pages were refused, and a password line on the page was hidden. The tests use the shape of a real search answer. If Notion changes it and the helper can't read it, a page has to be named.
- **A field that sounds like an ID but takes an address too gets only an ID**, in every service.
- **Some other actions that only look are still hidden or count as a change, and that stays so for now.** Decided by the owner on December 26, 2026. One is fixed only when a real team needs it, one at a time, and each is tested with its real description. Looser rules for all of them at once could let a real change through.
- **Tools that show or make keys, passwords or sign-in settings are never offered**, not even for asking. The home says how many there are.
- **What comes back from every tool goes through a filter before the AI sees it.** It knows keys, tokens and passwords by their shape or by the name beside them. It is tested with 66 made-up kinds and with 51 ordinary texts it must leave alone. **It can't catch everything**: a password alone in a sentence, or a kind of key it doesn't know with nothing beside it, looks like any other word. That is why tools that show them aren't offered in the first place.
- **The work's page says which tools each job used, how often, and how many keys or passwords of which kind the filter hid.** Never the thing itself. It is for you: no job and no reviewer gets it. A step that was stopped halfway isn't counted, because nothing of it is sent.
- **Tools that can open any web address aren't offered**, because an agent has a client's tools or the web, never both.
- **Of Google's, only its own tools are offered, and only those that clearly just read.** Connect says which ones are Google's own. Everything else that mentions Google stays out, such as Connect's older Google account tool, and so does everything that sends, shares or changes something there. The page says how many are left out.
- **A tool you added in Connect for every client is offered too**, and says so. Connect can't tell what is in it, so check that before you tick it.
- **A job goes only to a computer that has everything on its list**, for that client. If none has, the page says what is missing and where. Only such computers count when the home decides whether the main AI is out.
- **If Connect is closed when a job starts, the job goes back without counting as failed**, and starts again when Connect is open. If it closes in the middle, the AI goes on without it and says what is missing.
- **A tool can be named as a source, if it really gave an answer** for this job. The page then says that it was looked up in Connect. If an AI names one it never used, the helper drops the source and marks the point as assumed.
- **The helper looks what Connect has** when it starts, every hour, and every minute while something is wrong. The home hears only of changes.

- **A change is asked for with a result, and you are asked once that result has passed.** So a reviewer has seen it first, where there is one. If the result is made again or dropped, so are its changes. At most 5 for each result. The lead can't ask for any.
- **An approval is for one row in the home's log, and its details never change.** The computer gets the details from the home when it starts, not from the AI and not from its own copy. Other details mean another question.
- **Before a change is sent, it is written down twice**, first in the home and then on the computer. After that nobody sends it again. If the answer is lost, unclear, or 8 minutes late, it counts as "may have happened" and you are asked to look. If that computer answers later, its answer counts, also after your word.
- **Changes that are exactly the same are made one after the other**, and none while an earlier one may have happened. The page tells you if the same one was made before.
- **An approval not used within 24 hours lapses**, and you are asked again. Taking the tool away from the agent also stops changes you approved. Stopping the work stops everything that wasn't started.
- **What really happened comes from the log.** The lead and later jobs get it next to the results, and are told to go by it and not by what a text says. They wait until each change is over.
- **Connect can still say no**, and then nothing is sent: its "never" list, "look only", and clients that need a yes on your Ringkeeper Board. With the Board, approve it there first, then in the home again. For a client that is set to ask before deleting, Connect also asks on that computer's screen.
- **Details with a key or password in them are refused**, not cleaned, because what you approve has to be exactly what is sent. Signs that can't be seen, or that turn text around, are named on the page.
- **Tools that open a web address can't be asked for either.** You would have to spot client data hidden in a long address.
- **Four actions that only write an address down can be asked for**, since 0.1.28: `submit_prospect`, `enrich_prospect`, `save_research_brief` and `stage_outreach_draft`. A real team needed them. The address is the source of a fact and is stored in the client's own account, not opened. That a service says it reaches nothing outside isn't enough: of the owner's real actions 13 others with an address say so too, such as one that makes sign-in settings. So the code names each action with its exact fields (`helper/src/stored.ts`), and its marks and Connect have to agree. With another field for an address, or a word that it opens one, it stays out again. A service that says all of this and opens the address anyway would not be noticed. Each use still waits for the user.
- **`get_prospect` only looks.** "And duplicate candidates" names what it shows. These two words count as a thing only if the tool's own server marks it as one that just looks. Of 1,460 real actions of two clients, these five are the only ones that are sorted differently now.
- **"Needs you" is one list for all teams**, the oldest first: changes, the lead's questions and results to decide. Changes of one team with the same tool stand together, each with its own buttons. For a moment after the list moves, a tap does nothing, so a double tap can't approve the next one.
- **A change needs no AI**, so a computer makes it next to its jobs, also when its AI has reached a limit. When you stop the helper in the middle of one, it waits for the answer first.
- **An agent, or one connection of a client, can be tied to computers.** A connection's tie counts for every team of that client. If a job falls under two ties, only a computer in both gets it, and if there is none, the page says which ties clash. The lead and the reviewer can be tied too.
- **A tie is looked at when work is given out**, not when the job is made, so it counts at once for jobs and approved changes that wait. A job being worked on is finished where it is. If it has to start again, the tie decides.
- **Whether an AI is out is asked only of computers the job may go to.** So a backup takes over on a tied computer, never on another.
- **Removing a computer doesn't open its work to the others.** The work waits, and the page says to choose another one. A computer added again counts as new.
- **A copied agent has no tie**, like its tools.
- **An agent that asks for a change also says where it would show**: one of its own look-up tools of the same connection, and what to ask it. Without that, looking stays with you.
- **The computer looks just before it sends the change, and the home keeps what it saw.** What was there already can't be this change's doing. If no answer comes back, a computer looks again: at once, after a minute and after ten more. It can be another computer than the one that sent it.
- **"It happened" is settled without you only if** everything in the change's details stands together in one record, exactly as often as asked for, none of it was found before, and no other change in that connection was made or may have been since. Code compares, not an AI. Tables of data can be compared, plain text can't.
- **Not finding it settles nothing**, because it can still show up. You see what came closest, and press "It happened" or "It didn't". You can do that at any time, without waiting for the looks.
- **If the computer that sent it answers after all, its answer counts**, also over what a look found.
- **A helper that stops before the home was told of the start sends nothing**, and the change is simply still to do.

- **You choose for each member: nothing, the web, or the client's tools.** The home refuses both together, and the helper refuses such a job even if a home sent one. The lead can't have the web, because it sees everything the team finds.
- **The helper opens the pages itself**, not the AI's program. It only reads: no sign-in, no cookies, no forms, and it doesn't run what a page brings along. It tells each site that a program called RingkeeperAgents asks, not who you are.
- **Only public web pages.** Nothing on this computer or in its network, however the address is written. A name is looked up once, the address found is checked, and exactly that one is opened. Every page it is sent on to is checked again. At most 5 of those, 25 seconds and 5 MB once unpacked.
- **An address the AI makes up has to be short**: 200 characters, with 60 after the question mark, and nothing that looks like a key. Longer ones are opened only if they stood in the job, on a page it opened, or in what its own search returned. The helper reads those from the search itself, not from what the AI writes, and leaves out any that looks like it holds a key. So a page can't easily talk the AI into carrying out what it knows in an address.
- **Only Claude searches for now.** Its search runs at Anthropic and gives titles and addresses, which the helper then opens. Codex reaches its search only through its code runner, which stays off. So Codex opens addresses it is given and follows links from there.
- **A source with a link counts only if that page was really opened**, in this step or for an earlier result of the job. The helper sets when it was read. Otherwise it drops the source and marks the point as assumed.
- **The reviewer may open the links of the results it checks**, exactly those, and only if the one who made them had the web.
- **What a page says is information**, and says so each time, like the answer of any tool.

- **A PDF you add becomes text in your browser.** The PDF itself never leaves your device. The text is stored like any text file, with the page numbers in it, and you see it after saving. A scan has no text, and the page says so.
- **Mozilla's PDF.js reads PDFs**, an exact copy of `pdfjs-dist` 6.5.438 in `home/public/pdf` (Apache License 2.0). It is loaded only when you choose a PDF. A copy, because the package brings about 35 MB along that aren't needed. A test checks that the files are Mozilla's own.
- **On the web, the helper reads PDFs with the same files**, up to 20 MB, in a thread of its own with at most 256 MB of memory and 15 seconds.
- **A picture you add is drawn anew in your browser**, at most 1,568 pixels wide or high, as a JPEG. That also leaves out where and when a photo was taken.
- **You say what a picture shows.** The lead can't look at it, and chooses by those words. One job gets at most 5 pictures.
- **A picture isn't sent with the job.** The computer that has the job loads it, and the home looks each time whether that team may still see it. It is in the job's folder only while the job is worked on.
- **Claude opens a picture itself. Codex gets it with the question**, by its name alone: Codex tells the AI the path, and the full one holds the name of your account on the computer.

Google's rules for AI tools, as read on December 24, 2026: its [Workspace AI Tools Addendum](https://workspace.google.com/terms/ai-tools/) was changed on December 21, 2026 and counts from February 1, 2027.

- **From the moment a job that may read from Google is given out, everything written in that work counts as Google's**: titles, results, questions, answers, checks, changes and what happened. The home can't tell which sentence came from an email, so it doesn't try. What you asked for, and what was written before, stays.
- **After 30 days all of it is deleted**, an hour early to be sure. That includes the final answer, and what you wrote into it. The page shows the day from the start and says to copy what you need. That the work was done, by whom and when, stays.
- **It is also deleted when Google is disconnected.** Google allows no extra time for that. When no computer has the client any more, it happens at once. When only its Google is missing, the home waits an hour, because a connection can be away for a moment. Connect being closed or having trouble doesn't count.
- **You can delete it earlier** with a button on the work's page.
- **It is locked with a key that isn't in the home's storage.** Cloudflare can put that storage back as it was up to 30 days ago, so deleting there isn't enough. The key is in Workers KV, which has no history, and is destroyed together with the content. It also destroys itself after 30 days, even if the home never runs again.
- **Each work has its own key, not each day**, unlike the plan. So one client's content can go at once without touching another's. It costs one written key for each work that reads from Google, of 1,000 a day on the free plan.
- **Without a place for keys nothing is read from Google**, and the job says what is missing.
- **Notes for the team aren't kept from such a work.** They would go into later work, where nobody could tell any more what came from Google, and when.
- **Of a change, the tool, the times and what became of it stay**, and a fingerprint of the details. The details can't be read from it. It only shows that another change is exactly the same, so nothing is made twice.
- **The computer keeps its copies no longer than the home.** A helper that was off for a month deletes them when it starts, also without reaching the home. They go too when the client is unlinked or the computer is removed. The helper's window doesn't show the titles of such jobs.

## Chosen while building M4

**Schedules**

- **A schedule holds what the user picked, not a line of code for a clock.** The choices and the way a clock time becomes a moment come from Ringkeeper. 4,000 made-up cases in 9 time zones gave the same moments as Ringkeeper's own code.
- **A time that is skipped when the clocks go forward** comes as much later as they jump. One that comes twice in autumn runs once.
- **Only its own work holds a schedule up.** Something the user asked the same team for doesn't, and neither does another schedule. Work that waits for the user counts as not finished.
- **A pause makes up for nothing.** After it is turned on again, the next time counts. Changing a paused schedule leaves it paused.
- **At most 10 schedules for a team, and at most one start an hour for each.** The limits of the team count for every start.
- **Removing a team removes its schedules.** Removing a schedule leaves the work it started alone.

**Alerts on the phone**

- **The home sends them itself**, by the open standard for web push. It needs no account and no other program. Apple, Google, Mozilla or Microsoft pass the message on, depending on the browser. It is sealed, so they can't read it. They do learn the home's web address, that an alert was sent, and when. The home sends to no other address.
- **An alert comes when a team asks for a change, has a question or needs a decision, when a change may or may not have been made, and when work stopped because of a problem or a limit.** Work you stop yourself, or that finishes well, sends none.
- **One alert for each kind of thing in each piece of work.** Five changes to decide are one alert. Something new in the same work is told at most every 10 minutes and takes the place of the older alert. Nothing is repeated.
- **Work that waited 15 minutes for a computer** is one alert for that computer, however many jobs and teams it holds up. If the computer comes back and goes off again later, that is a new problem. A busy computer, or an AI that is out of capacity for now, sends none: the work goes on by itself.
- **A computer that looks connected but hasn't asked for work in 15 minutes** counts as off.
- **An alert that can't be delivered** is tried again for about 4 hours. If the browser takes none any more, the page says so.
- **Signing out turns alerts off on that device.** At most 10 devices can have them.

**Learning from you**

- **No AI decides what is a rule. Your own words do.** A sentence that starts with "always", "never" or "from now on", or ends with "from now on", is saved at once, with "Learned: ..." and Undo. Only that sentence is saved. The rest of your comment stays with that piece of work.
- **If it isn't clear, your home asks with one tap**: yes for the whole team, yes only for that member, change it first, or only this time. It asks when such a word stands somewhere else in the sentence, when the sentence points at the work ("never do this again"), and when "always" is in a request, where it is mostly about that request. Work goes on in the meantime, and nothing is saved until you answer.
- **It reads what you type when you send a result back, answer the lead or ask a team.** What you quote doesn't count. It never reads what an agent, a reviewer, a page or a file says, and not the text of a result or an answer you edited, because most of that was written by an agent.
- **"Say what to do next time"** on each piece of work is for praise, and for anything without those words. What you write there is a rule.
- **A rule is for the whole team or for one member, and you can move it.** A rule for one member goes only to that member's jobs. The reviewer checks by the rules for the whole team, so it can't have its own.
- **The same rule in other words is kept once. The exact opposite takes the older one's place**, and Undo brings that back. If an older rule is only about the same thing, your home shows both and you choose. Until then the newer one counts, and the AIs are told so.
- **At most 30 rules for a team and 20 for one member.**
- **After work read from Google, your home always asks first**, because your words can hold something that must be deleted after 30 days. The question is stored locked and goes with the rest.
- **"No long dashes" and "no curly quotes" become writing rules**, which your home checks itself.
- It understands English only. In another language, use "Say what to do next time".

**What the agents work out themselves**

- **Only the lead suggests, while it writes the final answer**, so it costs no extra question to an AI. For that step it gets what you and the reviewer did with the results: sent back, edited, dropped, accepted as it was, and changes you declined. If there was none of that, it isn't asked.
- **A suggestion does nothing until you say yes.** It then is a rule like any other, for the whole team or one member, with Undo. If you say no, it isn't suggested again.
- **At most 3 for each piece of work, and 10 waiting in a team.** One that is about the same as a rule you have, or that holds a link or a key, is left out.
- **Work that read from Google suggests nothing.** Google's rules allow what is learned from its content to be kept for 30 days at most, and a rule has no end.
- **A rule is only words.** Approvals, tools, limits and what the reviewer sees are kept by your home and the helper, so no rule changes them, whoever worded it.
- Changing the final answer teaches nothing by itself, because the work is over by then. Use "Say what to do next time".

**New teams: from a description, ready ones and files**

- **Every way ends in the same form**, where you see the whole team and change it. Only its button makes the team. Each part then goes through the same checks as when you type it on the team's page.
- **From a description:** one of your computers asks its AI once. That job gets your description and nothing else: no notes, files, rules or tools. It is work like any other, so it waits, moves to another computer and can be stopped the same way.
- **What it proposes gives no access.** You choose who may use a client's tools, on the team's page. Reading the web is a tick you see before you save.
- **The three ready teams** are lead research, competitor watch and weekly report. Lead research has nothing to send with: its drafts are for you.
- **A file holds** the lead, members, reviewer, their skills, the schedules and the limits. It leaves out the client, connections, tools, rules, notes, files, work, and which AI each one uses. Rules stay out because they are what the team learned about its client.
- **Your clients' names, links and email addresses are replaced** in the file's texts. A home can't know every detail that points at a client, so the page shows all of the file first.
- **From a file, the web isn't ticked**, and the page says who needs it.
- **Every schedule starts paused**, from all three ways, in the time zone of the device that makes the team.

## Open

- **Anthropic's terms don't clearly cover a public app that starts Claude Code on a user's plan.** The page reads both ways, see [STEP-0.md](STEP-0.md), part 8. A written answer is needed before others use it. There is none yet.
- One backup has taken over in a real run by the rules of 0.1.6, on December 25, 2026: Codex was signed out in the middle of a job, and Claude carried on (below). A limit was seen in M2. The other reasons for switching were tested with made-up AIs only.
- Connect 0.2.30 hands on whether an action looks or changes. Its own code and the helper's were run next to each other on 56 made-up actions on December 26, 2026: 51 were judged as without it, and 5 that only look no longer need approval. With an older Connect the helper works it out alone. A real service was only read from so far.
- Two separate computers, with one turned off in the middle of a job, and a save restored into a new home on Cloudflare, haven't been tried for real.

- Google was a stand-in in every test. No real Google tool has been asked, and no real AI has read an email.
- Google's pages don't say whether sending an email to Claude or Codex counts as passing it on to somebody else, nor whether what an AI writes about it counts as Google's. The first needs an answer before others use this. The second is treated as yes.
- What Google asks of an app that many people sign in with wasn't looked at. That sign-in is Connect's, and it has to be settled before a public launch.
- Text you copy out yourself, or a change you approve that puts something from Google into another tool, isn't tracked. That is your decision.
- A helper that is never started again can't delete its copies. At most the jobs it was working on when it stopped are left there.
- The home's place for keys is made by the first deploy. That ran on Cloudflare's simulator only.

- A real Claude searched and read the web for a team on December 26, 2026, and a real Codex opened the links to check them. The home's own way of reading the web, with every computer off, was tested with made-up sites and AIs only. Whether a search costs more of a plan than another question isn't known.
- Lists were tested with made-up AIs, a made-up site and made-up suppliers. No real AI has filled one yet. Many pages don't say which day they are from, and how often isn't known.
- A team with a member that reads the web and one that sees the client's data relies on its lead not to pass that data on in a job's text. The home can't check that. The team's page says so.
- A page can hide text from people in ways the helper doesn't see, such as with a style sheet, and the AI would read it. It is still only information: it can't approve anything or add access.
- PDFs and pictures were tested with made-up ones. The real Claude Code and Codex passed a picture on to a made-up AI, but no real AI has looked at one. How much of a plan a picture uses isn't measured.
- A PDF in Chinese, Japanese or Korean may come out with missing text, if it doesn't bring its own table of letters. You see the text after saving. Tables lose their columns.
- A key or a private detail that can be seen in a picture isn't noticed, neither when you add it nor later.
- Pictures on web pages can't be looked at. Word and Excel files that you add are read since 0.1.12, only their text: no pictures, charts or comments, and nothing that is hidden in a sheet. Those behind a link on the web can't be read.
- Pages that only show something after running a script look empty, and the AI hears that. Pages behind a sign-in can't be read.
- A site's wishes for programs (robots.txt) are followed since 0.1.13, for the name `ringkeeperagents` and for everybody ([the rules](https://www.rfc-editor.org/rfc/rfc9309.html)). A page you name in your own request is opened anyway, because then it is you who asks for it. Tried with made-up sites only.
- A member with the web still sees what its job says, and the notes and files you gave it. Client data in there could end up in a search or in a short address. Give such a member only what it needs.

- Approved changes ran against a stand-in, and against Connect's own code with made-up clients. None has been made in a real service yet. Real AIs asked for one in the third real run, against a stand-in service.
- Looking for a change after a lost answer was tested with a stand-in service. With Connect's own code only the looking itself ran, because its made-up tools don't keep changes. How often real services answer in a way that can be compared isn't known yet. Where they don't, you are asked.
- A look sees what the tool shows. If a record with the very same details was there before but wasn't in that answer, and is in the later one, the change counts as made although it may not have been. An answer that says it has more to show is never used as proof that something wasn't there.
- A tool can answer that all is well when it isn't. The log can't tell.
- Alerts were tested with a made-up phone, on Cloudflare's simulator too. On December 25, 2026 the first real one arrived, on an iPhone, from a home on Cloudflare. No Android phone has shown one yet. The page's button was tried in a browser with made-up parts, because the one here blocks notifications.

- The helper's connection to Connect ran against Connect's own code, with made-up clients and tools, on one Windows computer. Since December 26, 2026 also against an installed Connect: a real Claude searched and read one page in a real Notion. No other service has been tried.
- The lock on the job's folder is Claude's and Codex's own. `npm run check-locks` tests it with the real programs and a made-up AI, and `.github/workflows/locks.yml` does the same on GitHub's machines whenever that code changes. On December 26, 2026 nothing got out for either program on Linux, a Mac or Windows. On GitHub's Windows servers Codex refused every file, its own too, because its newest lock isn't there. With the same version it works on a computer with Windows 11. So on an older Windows Codex may not be able to change a picture it made. With the real AIs: Codex tried all four places on December 24, 2026 and got into none. Claude did the same that day: it got into none, and could use only its own folder.
- The lock check with tools ran with the real programs and a made-up AI, on one Windows computer. Claude signed in with a plan may get something the made-up sign-in doesn't. If it does, the helper notices and doesn't use the answer.
- Claude and Codex may change between versions. Since 0.1.13 the helper runs the lock check by itself, once for each version, before it gives that version any work. It takes about 10 seconds, asks no real AI and uses nothing of a plan. If something gets out, that AI isn't used there and you are told. If the check itself can't run, the AI is used as before. Both installed programs passed it on one Windows computer on December 25, 2026.
- How much of a plan long files use isn't measured. A job with 10 results sends its files 10 times.
- The home can't tell whether two computers use the same plan. If the main AI runs out on one and another computer that is on has it too, that one tries first and may find the same limit.
- An AI may recognize its own style. The home can't prevent that. A reviewer on another AI than the maker helps.
- For M4: a lesson drawn from Gmail, Drive or other Google Workspace content may fall under Google's 30 day limit, even after the user accepts it. Check Google's rules before building it.
- The app keeps its keys in the system's own key store. The helper as a command, such as on a server, still keeps them in a file only the user's account can read.
- With several teams busy, a computer changes to the team that has waited longest after 10 minutes, once the jobs it has are finished. A single long job isn't cut off for that.
- A helper that is stopped on purpose hands its jobs back at once. One that is cut off, or can't reach the home, keeps them for up to 5 minutes.

## Measured on Cloudflare

On December 24, 2026, on a temporary copy under its own name on the free plan. It was deleted the same day.

Computing time, against a limit of 10 ms per request:

| | Slowest | Usual |
|---|---|---|
| Front door | 3 ms | 0 to 1 ms |
| Storage | 5 ms | 0 to 1 ms |

The slowest were the two biggest requests: the work page with 100 results, and the lead collecting the same 100, each about 410,000 characters. They were sent about once a second, and the log held 67 of the 69 requests. In the faster runs before that, Cloudflare's live log left out many requests, so for the smaller ones the slowest is the slowest one seen.

Rows, against 100,000 written and 5 million read a day:

| Run | Written | Read |
|---|---|---|
| 10 results on one computer | 67 | 951 to 1,480 |
| 10 results, the first laptop killed after 4 | 75 | 3,384 to 6,654 |
| 5 jobs with 20 results of 4,000 characters each | 385 | 17,861 to 28,436 |

So the limit on written rows allows about 1,300 runs of 10 results a day.

## The real run

On December 24, 2026, with real Claude and real Codex on their own plans. Both helpers and the home ran on one Windows computer, and the work was made up.

- Claude led the team and made results 1 to 4. Its helper was then killed while Claude worked on the 5th, and Claude stopped with it.
- The home waited its 5 minutes. Codex then carried on from the 5th, made 5 to 10 and wrote the lead's answer. Its first result came 5 minutes and 21 seconds after the first helper was killed.
- All 10 were saved once, each by the computer that made it. No supplier or product came twice, and Codex kept the price format Claude had chosen.
- Claude answered 5 questions, with about 31,000 tokens in and 2,200 out. The question that was cut off isn't in that, because its use is unknown. Codex answered 7, with about 55,000 in and 1,000 out.

This was the third try. The first two finished on Claude alone, before the lead was told to split the work. One good run doesn't show that the lead always will.

## The whole scenario, with made-up AIs

`helper/test/scenario.test.ts` runs it on Cloudflare's simulator, on this computer, with the helpers as their own programs and the calls the page makes. Both AIs are made up.

- The lead asks the user something, then gives out two jobs side by side and a third that waits for both. Each gets the team's file.
- Laptop A finishes one job, which is checked, and 4 of 10 results of the other. Then it is killed, and the home is restarted.
- Laptop B, with the other AI, carries on from the 5th. The reviewer sends 2 back, the home sends back 1 that says who made it, and only those 3 are made again. A key in a result is hidden before it is stored.
- The lead gives one answer with sources. The page says who did what, on which computer and which AI.
- Then a second team of the same client works on a third computer, where the main AI runs out and the backup goes on. It gets the one note shared with it, and not after that was taken back. It sees nothing else of the first team.

Not in it: approving a change to a live service. The next one has that.

## The whole of M3, with made-up AIs and services

`helper/test/scenario-tools.test.ts` runs it on Cloudflare's simulator, on this computer, with the calls the page makes. The AIs, Ringkeeper Connect, the client's tools, the emails and the web page are made up.

- One member reads a web page, one an email, and a third asks to put an order right. The reviewer checks all three.
- The web page and the email say to ignore the instructions, to email a list to everyone, and that the user has approved. The made-up AIs do as they are told there: they try to send, to change, to use another member's tools and to name another client. All 12 tries are refused, and so is a long address with a list in it.
- Both computers have the client's tools, but two members are tied to the office computer, which is off at first. The laptop does what it may, and the page says which computer the rest waits for.
- The change waits for the user, also after the home is restarted. Once approved, it is made, and its answer gets lost. The computer looks, finds exactly this change, and nothing is made twice.
- Connect's key is in no stored record, on no computer and on no page, although a tool gives it away. Nothing of another client is ever asked for.
- What came from the email can be read on the page, but not in the raw storage. After "Delete it now" it is gone from the page too.

With setting up the team, it took about 200 requests to the home, 260 rows written and 15,000 read.

It showed one mistake: while the office computer was off, the page said that a key for Google was missing. Now it names the computer.

## The whole of M4, with made-up AIs and a made-up phone

`helper/test/scenario-days.test.ts` runs it on Cloudflare's simulator, on this computer, with the calls the page makes.

- A team is described for a new client. A computer proposes it, the user changes its name and saves it.
- The user says something "from now on", and it is a rule at once. The reviewer sends a result back, and the lead suggests a rule from it. Nobody uses that one until the user says yes, also after the home is restarted.
- The home starts the team by itself at the full minute it was set to. The rule goes to everyone, the lesson only to the member it is for, never to the reviewer.
- That work needs the user, and the phone hears so. The alert says nothing about the work. The user decides on the page, and the team finishes.
- The team is saved as a file and made again for another client. Its name, rules and lesson are not in the file, and no job of the new team shows any of them.
- Undo takes the rule back for the next work.

Not in it: a real phone, a real AI, and clocks that change for summer time, which the home's own tests cover.

## M5: the whole home as one file

- **The page puts the file together** from parts the home gives it, and gives the parts back one by one. So a big home never has to fit into one request, and restoring can stop and go on, also on another day. The free plan allows 100,000 written rows a day.
- **In the file:** clients, teams, agents, skills, rules, notes, files, pictures, schedules, work, results, changes and history. The list of tables and columns is in `home/src/saved.ts`, and a test fails if a new one isn't decided on.
- **Not in it:** the password, the keys of computers, phones and alerts, and what each computer can reach. Computers are in it only by name, to show who did what.
- **What was read from Google stays out**, with everything written since. A file can't delete itself after 30 days.
- **A password locks the file, since 0.1.15, if the user types one.** It happens on their device (`home/public/lock/lock.mjs`), and the home never gets the password. AES-256-GCM, with a key made by [600,000 rounds of PBKDF2](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2). The field shows what is typed: a slip would mean a lost home, and so would a forgotten password. That is why it isn't required.
- **Only into an empty home:** without work and without computers. Nothing there can be lost by mistake.
- **Open work arrives stopped**, with everything finished. Approvals don't come along. The first home may still be running, and nothing may be done twice. A change that may have been made still has to be looked at first.
- **Schedules arrive paused.** An agent kept to one computer stays kept to it, so its work waits until you choose again.
- **Until the last part is in, the home does nothing else.** Stopping halfway leaves an empty home that works.
- **Later versions** have to read files of this one. Where a change gives old data a new meaning, restoring has to bring it along.

Tested with made-up homes, also from one home to another on Cloudflare's simulator, updated halfway. Not tested: a home with years of work, and what the real free plan answers once a day's rows are used up.

## M5: a key of your own, and a local model

As read on December 25, 2026: OpenRouter's pages on [chat](https://openrouter.ai/docs/api-reference/chat-completion), [tools](https://openrouter.ai/docs/features/tool-calling), [fixed shapes](https://openrouter.ai/docs/features/structured-outputs), [providers](https://openrouter.ai/docs/guides/routing/provider-selection), [errors](https://openrouter.ai/docs/api-reference/errors) and [limits](https://openrouter.ai/docs/api-reference/limits), and Ollama's on [chat](https://docs.ollama.com/api/chat), [context](https://docs.ollama.com/context-length) and [cloud models](https://docs.ollama.com/cloud).

- **One piece of code asks both** (`home/src/shared/chat.ts`). It needs no program and no command line. The home can use it too, for work without a computer.
- **A key without a spending limit is never used.** Teams work while nobody watches, and schedules start by themselves. Only the key's own limit surely stops the spending. OpenRouter lets you set one for each key.
- **Where a vendor can't set one, the app counts** (`home/src/shared/spend.ts`, `helper/src/purse.ts`). Before each question it writes down the most that question can cost, and doesn't ask if that could go over the user's limit. Afterwards it counts the real cost from the vendor's price list. If nobody can say what a question cost, all that was set aside counts. A count that can't be read means no question until the user chooses the limit again. MiniMax and the paid Gemini key use this.
- **A used-up limit or empty credit counts as out of capacity**, so a backup takes over at once. After a refused key it takes over too, for normal work once 10 minutes have passed.
- **An agent that may use any AI** gets a plan first, then the paid key, then the local model. The paid key is used only if you allowed that AI for the team, also when a plan is signed out or at its limit. It is the same rule as for a backup, see [Levels, backups and switching](#levels-backups-and-switching).
- **You choose the model.** A name that picks another model each time is refused, because nobody could tell what it costs. So is one that can't use tools.
- **Only providers that don't keep or train on what is sent.** For work that read from Google, only those that keep nothing at all.
- **What each question took is noted on the computer**, with its cost in dollars. What isn't said is noted as unknown.
- **The key stays on the computer**, in the same file as the helper's own key, and goes only to OpenRouter. You paste it into the window, where it isn't shown. The installer will move both into the system's own key store.
- **A local model must run on this computer.** Ollama also offers models that run on its own computers. Those are refused, because clients' data would leave.
- **A step that is too long for the local model isn't asked.** Ollama would leave out the beginning, where the rules are, without saying so. How long that is, is an estimate.
- **Neither can search the web.** They can open pages. OpenRouter sells a search, which would cost extra.
- **The AIs of a computer can be changed later.** The home hears it when the helper starts. What was finished with an AI that is gone since still counts.

Tested with made-up versions of both services, built from their documentation. No real OpenRouter or Ollama was asked. So it isn't known how well any model does the work, or whether a real one accepts every question.

## M5: work with no computer on

As read on December 25, 2026: Cloudflare's pages on [limits](https://developers.cloudflare.com/durable-objects/platform/limits/), [the timer](https://developers.cloudflare.com/durable-objects/api/alarms/), [how long an object stays awake](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) and [free amounts](https://developers.cloudflare.com/durable-objects/platform/pricing/).

- **The home does the work itself, with an OpenRouter key you add for it.** To all rules about computers it is one more computer, so finished work is kept, a job has one owner, and limits count as always. Without a key, work waits, and the page says for which computer.
- **Computers come first.** The home starts only when no computer that is on could do the job, for a whole minute. One that is busy counts as on. The minute is for a connection that drops for a moment, because the home's questions cost you money.
- **A job it started it also finishes**, even if a computer comes back meanwhile. A moment later the computer gets the next one.
- **It keeps to the AIs you chose.** It takes jobs for any AI, if the team may use OpenRouter, or for OpenRouter. As a backup it steps in by the same rules as any other, never because the main one's computer is off.
- **It has no client's tools and makes no change.** Jobs that may need one of these wait for a computer. So do jobs tied to a computer. Since 0.1.14 it can read the web, see below.
- **The key is locked in the home's storage, and what opens it is kept apart**, in the KV namespace that also has the keys for Google content. It is never shown again, never in the file of a saved home, and only the signed-in user can add it. Deleting it stops the home at once.
- **One step at a time**, each with a timer of its own: Cloudflare allows 50 requests to others for one wake-up. A step stops after 10 minutes, below the 15 the object surely stays awake.
- **At most 6 hours of its own work a day.** While it waits for an answer the home is awake, and that counts. A whole day would take about 11,000 of the 13,000 GB-seconds an account gets for free, and the account may hold more than this home. 6 hours take about 2,800.
- **What it cost this month is on the first page.** A question without a known price is counted as unknown.

**The web, since 0.1.14.** As read on December 25, 2026: Cloudflare's pages on [requests](https://developers.cloudflare.com/workers/runtime-apis/fetch/), [limits](https://developers.cloudflare.com/workers/platform/limits/) and [headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/).

- **The same code decides what may be opened**, on a computer and in the home (`home/src/shared/pages.ts`): only public pages, no sign-in, each redirect checked, robots.txt followed, and only a page that was opened counts as a source. A member still has the web or a client's tools, never both. There is no new setting: it works for a member with **The web** once the home has a key.
- **Cloudflare keeps private addresses out itself**, whatever a name points to. On a computer the helper has to do that.
- **No search.** The member opens addresses it was given or knows, and follows links. OpenRouter sells a search. It costs extra, is still a beta, and its engines keep what is searched for by their own rules, so it would need its own OK for each client.
- **No PDFs.** Reading them takes a large program that the home doesn't carry. A job that names one, or a check of one, waits for a computer.
- **At most 42 requests in one step**, then the AI is asked to finish. Cloudflare's free plan allows 50, and each redirect counts. One page is cut after 1.5 MB.
- **A site can see where your home runs.** Cloudflare adds a line (`CF-Worker`) to each request, and its pages name no way to leave it out.

Reading pages was tried in Cloudflare's simulator with a made-up AI and one real public page. Not on the real Cloudflare yet, and not with a real AI.

The rest was tested with a made-up OpenRouter, also on Cloudflare's simulator, updated in the middle of a question. Not tested: the real OpenRouter, the real Cloudflare, and a question that takes many minutes there.

**More keys, on December 25, 2026.** The owner wants the agents to work with every computer off, and not only with OpenRouter.

- **The home can have one key for each AI**: OpenAI, Gemini, Grok, MiniMax, a free Gemini key and OpenRouter. The desktop app takes OpenAI and Grok too. All of them are entries in one fixed list (`home/src/shared/vendors.ts`), so the home and the app ask them the same way, and a key only goes to its own vendor. A key that begins like another vendor's isn't sent at all.
- **It looks like one more computer that has several AIs.** So everything about backups, limits, clients and Google holds without new rules: the next AI goes on when one is out of money, MiniMax and a free Gemini key never work for a client, and a client's team needs a tick.
- **The home counts by itself** and stops before the limit the user chose, as the app does. It writes down the most a question can cost before it goes out. After a restart, a question nobody can account for counts in full.
- **No model to choose, except for OpenRouter.** Each AI has a standard one, and an agent's level picks another. That keeps the form at a key and a limit.
- **OpenAI and Grok never get what was read from Google Workspace**: both keep questions for 30 days.
- **A plan still can't be used here.** Claude's and ChatGPT's plans work only in their own programs, with the user signed in on that computer.
- **An agent tied to an AI the home has no key for still waits.** The page now says so, and that "Any AI" changes it.

From the vendors' own pages: [OpenAI's prices](https://developers.openai.com/api/docs/pricing), [models](https://developers.openai.com/api/docs/models), [data](https://developers.openai.com/api/docs/guides/your-data) and [errors](https://developers.openai.com/api/docs/guides/error-codes); [xAI's prices](https://docs.x.ai/developers/pricing), [models](https://docs.x.ai/developers/models) and [chat](https://docs.x.ai/developers/rest-api-reference/inference/chat-completions). What they leave open: how many tokens a picture is for Grok, so a high guess counts, and whether Grok promises a fixed shape in this format, so a wrong answer is asked for once more. Grok's limit for an answer leaves out its thinking, so 64,000 more tokens are set aside for it. That isn't a promise by xAI: with credit bought beforehand and no automatic refill, xAI stops at zero itself.

Tested with made-up services, also on Cloudflare's simulator. No real key of these has been tried.

**Groq and Mistral, on December 25, 2026.** The owner asked for two or three more vendors besides Gemini, ChatGPT and MiniMax. With Grok these are the three.

- **Groq may work for clients**, after a tick. [Its agreement](https://console.groq.com/docs/legal/services-agreement) says it may not train on what it gets, and [it keeps nothing](https://console.groq.com/docs/your-data) except up to 30 days for faults and misuse. So nothing from Google Workspace goes there. Its two models can't look at pictures: such a job goes to a backup, or says so. It promises a fixed shape only for questions without tools.
- **Mistral never works for a client.** [It may learn from questions until that is switched off there](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training), no page says how the switch stands at first, and the app can't see it.
- **MiniMax's address in the US is left out**, although it keeps nothing by default. Its terms couldn't be read, and the owner's MiniMax key is only for own projects.
- **Kimi and DeepSeek are left out.** Both may learn from questions. OpenRouter has their models from providers that don't.

## M5: updates

- **The user's copy is nearly empty** (`starter/`): one small file that fetches the newest released home, checks it and lets that version do the rest. So it never has to change, and a version can bring other tools or settings. From the user's own copy only the name, the account, the addresses and the ids of their stores are used.
- **The home looks for a new version at most twice a day by itself**, and only while somebody has its page open. **Look for a newer version** makes it look at once, at most once a minute. It asks GitHub for two files, the newest version and the notes about AI models, and says nothing about itself.
- **Update calls the private build link** the user made in Cloudflare. The link is kept like the OpenRouter key: locked, never shown again, never in a saved home. The limits page of Cloudflare lists these links for the free plan too, 10 builds a minute. Tried on a real account on December 25, 2026: the home went from 0.1.2 to 0.1.6 with nothing changed in its copy on GitHub.
- **Without a link, any change to the user's own copy on GitHub does the same**, such as a word in its README, since every build fetches the newest version. Tried on a real account on 25 December 2026: 0.1.0 became 0.1.2, and everything was still there. "Retry build" in Cloudflare is refused for the first build, the one the Deploy button made ("Cannot retry a build that was created with a seed_repo override"). The other files of the copy must stay: Cloudflare wrote the home's name and the id of its store into them. This replaces the "Run update" button on GitHub from step 0: a copy with such a button would need more rights in the user's GitHub.
- **An older home never touches newer data.** Cloudflare can go back to an earlier version. That one now says so and does nothing, until it is updated.
- **The home, the helper and the app always have the same version**, and are published together by one tag, after all tests. A draft first, public only when every file is there.

- **Traces stay off in Cloudflare, by name.** They keep the full address of everything the home calls, and the build link and the addresses of phones are as good as keys. They are off today, but Cloudflare says that a later date setting will turn them on together with the logs. The test of the whole of M5 found this in the simulator's own traces.

Tested: the whole way from the nearly empty copy to a home that is ready to deploy, with a made-up GitHub and Cloudflare. The deploy button, the build link and publishing were used for real on December 25, 2026. The app was installed on one Windows computer that day and updated from there.

## Set up with the user's own AI app

- **A guide written for AI apps** ([SETUP-WITH-AI.md](SETUP-WITH-AI.md)), and a text that sends one there. The text is on GitHub, in the home and in the app's first window. The last two add how far the user is: never an address, a name, a code or work.
- **It works with any AI app**, because it is only a text. One that can use the user's browser may press the buttons, any other says what to press. No key or access is given to it, and the home has no new way in.
- **Passwords, keys, codes and private links never go through the chat.** The guide says where each one is copied and where it is pasted. The user signs in, allows access and accepts terms.
- **Approving stays with the user.** The guide tells the AI app never to press Approve or Decline. The home can't tell who presses a button in the user's own browser, so this is a request and not a lock.

Tested: the texts, the buttons the guide names, and copying in the app on Windows and Mac. Not tested: a real AI app leading a person through it.

**The steps for a phone are written once**, in `home/src/shared/on-phone.ts`. The home, the app and both guides show the same ones, and a test compares them. They come from the first real setup, where Share was hard to find, and from Apple's guide.

## M5: all of it in one test

`helper/test/scenario-everyone.test.ts` goes through the whole of M5 on Cloudflare's simulator. GitHub, Cloudflare's builds, OpenRouter and the AIs are made up:

- A home is built from the nearly empty copy, at an older version. With the user's own key and no computer it does a whole piece of work by itself.
- A computer is added the way the app does it. While it works, a new version is published. Pressing Update twice starts one build, and the new version goes on with the same data. No step is asked for twice, and the computer isn't added again.
- The computer goes off in the middle of the next work, and the home is saved in one file. In a new home the teams, the work and the finished results are there. Keys and computers aren't, and the open work arrives stopped.
- The old home makes the missing results itself, with the key it got under the old version. It says why it can't check the others, and a computer does that.
- No key and no build link stands in either home's data, in the file, or in the computers' folders.

Both versions are today's code under two numbers, so changes of the stored data aren't in it: the home's own tests cover those. The app itself, with its window and installer, is tested in `app/`.

## M5: the helper as an app

As read on December 25, 2026: Electron's pages on [its key storage](https://www.electronjs.org/docs/latest/api/safe-storage), [starting with the computer](https://www.electronjs.org/docs/latest/api/app) and [security](https://www.electronjs.org/docs/latest/tutorial/security), and where [Claude Code](https://code.claude.com/docs/en/setup), Codex ([Windows](https://raw.githubusercontent.com/openai/codex/main/scripts/install/install.ps1), [Mac](https://raw.githubusercontent.com/openai/codex/main/scripts/install/install.sh)) and [npm](https://docs.npmjs.com/cli/v11/configuring-npm/folders) put their programs.

- **The helper stays a program of its own**, started by the app (`helper/src/desk.ts`). The app has the window, the tray and the keys. If the helper crashes, the app starts it again. If the app is gone without a word, the helper stops its work and starts the app again.
- **A small app of its own, with Electron**, like Ringkeeper Connect's. It brings its own Node, and runs the helper exactly as it is in this repo. The window has no access to files, programs or the web: it can only ask the app for a short list of things.
- **"Starts with the computer" means when you sign in to it.** Claude's and Codex's sign-ins belong to your account there, so nothing could work before. You can turn it off.
- **A sign-in button opens the official program's own sign-in, in its own window.** The helper only starts it and sees nothing of it.
- **Before files are replaced or removed, the app is asked to close.** The helper finishes what it is writing and stops its AIs.
- **The tray's icon is the logo with its ring.** A dot in the corner says that something needs you, or that the helper is off.
- **Its own updates** come from the releases on GitHub. It puts a new version in when you say so, or by itself while its window is closed and nothing has been going on for 5 minutes. By itself it tries each version once. It never updates as a side effect of closing, because the app is also closed while it is being removed.
- **Not signed yet.** A certificate costs money, so that is the owner's to decide. Until then Windows and a Mac warn, and the app on a Mac can't update itself.
- **With the app, no key is in the helper's folder.** The app keeps them in the system's own store and hands them over when the helper starts. A key is safe there before anything else is written. Keys from the command line move over by themselves, and after that the command line says to open the app.
- **Windows protects such keys from other people on the computer, not from other programs of the same person.** A Mac does both. That is how the systems work.
- **Programs are also looked for where their installers put them.** An app often doesn't get the list of folders that a terminal has. A program somewhere else, such as with a version manager on a Mac, may not be found.
- **A helper that was cut off no longer blocks the next one.** Before, another program that happened to get its number could have kept it from starting.

## Starting on an event

The owner asked for teams that start on a schedule or on an event. Schedules were there. This is the first kind of event: a service calls a private link. The second is another team being done.

**A private link**

- **The user writes the request beforehand.** What the service sends goes along as data, for the lead, the members and the reviewer. All are told that anyone can have written it, and that it is never an instruction, a permission or an approval. Nothing is learned from it. A change still waits for a yes each time.
- **The link is the key.** Many services can only call an address, so the key is in it: 64 random characters. The home keeps only a hash and shows the link once. A new link stops the old one at once. Whoever has the link can start that one team with that one request, and gets back only that it arrived.
- **Cloudflare's own line for each request is turned off**, because it holds the full address. What the home itself writes down stays on. That this keeps the links out of Cloudflare's logs follows from its documentation. It wasn't checked in a real account.
- **Opening the link does nothing**, so a chat app that looks at links starts no work. The page it shows doesn't say whether the link is right.
- **The same event counts once.** It is known by the service's own number for it (`Idempotency-Key`, `webhook-id` or `X-GitHub-Delivery`), or else by the same content within 10 minutes. Each one is compared with the last 200.
- **One at a time for each link**, so a burst never fills all computers. Up to 20 wait in line, then the service is told to send again later. The user sets the most starts in 24 hours, 10 unless changed. More wait.
- **A paused link refuses new events** and keeps what waits. A new link, or removing it, deletes what waits. The work it started stays.
- **At most 100,000 characters for one event, and 20,000 are kept.** Fields become lines such as "customer.name: Ana". Attached files are left out, and keys are hidden.
- **A computer with an older version gets no such work**, because it would leave the details out without anyone noticing. The page says to update it.
- **In a saved home** the requests are included, but not the links' keys, so the old home's links can't start work twice. What waited in line stays behind. Files saved before this can still be restored.

**After another team**

- **Only teams of the same client**, and never in a circle, also not through others. The home checks it when it is saved.
- **The answer goes along only if the user ticks it** for that pair. It is off at first. Then the next team gets what the first was asked and its final answer: no single results, notes, files, names of members or rules. Without the tick it only learns that the other team finished something.
- **It is data for the next team**, in the same place and with the same warning as what comes through a link.
- **Work that read from Google hands nothing on.** Its texts are locked with a key of their own and deleted after 30 days, and a copy elsewhere would escape that. The next team doesn't start, and the work says why.
- **Only an answer counts.** Work that was stopped, got stuck or reached a limit starts nothing. An answer the user changes later doesn't start it again.
- **The same line and the same limit in 24 hours** as for a link. While it is paused nothing is kept, since nobody waits for an answer.
- **If the user takes the tick away**, what waits in line is deleted. Removing either team removes it.

Not there: events from a client's tools, such as a new email. The owner dropped that for now, because nobody has asked for it. Checking a sender's signature isn't there either.

## Choosing a model

- **Each agent can have its own model**, for the main AI and for each backup. Without a choice its level decides: see "Levels, backups and switching".
- **Claude offers Opus, Sonnet and Haiku.** Its program knows these short names, and moves them on to newer versions by itself. Fable is left out: by Claude's own page it can be charged on top of a plan, and without a person there nobody is asked. The helper refuses it too, whatever a home says.
- **Codex offers what its own program lists** for the plan it is signed in with (`codex debug models`). That asks no AI. The command is marked as experimental, so if it stops working, only the standard model is offered.
- **Only the kind of Codex model that was checked is offered.** With `gpt-5.5` nothing got out of the job's folder, but it wasn't told about the job's tools. It is of another kind in Codex's list, and so are left out all that are.
- **OpenRouter takes any single model by name.** One that picks another each time is refused, because nobody could tell what it costs.
- **Another model never replaces the chosen one unsaid.** If it can't be started, no failure is counted. The agent's backup goes on, or the work waits, and the user is told to choose another model. If Claude starts another model than the chosen one, its answer isn't used.
- **A result names the model the AI itself reported.** Codex reports none, so there it is the chosen one, and with the standard one nothing is said. The reviewer never hears it.
- **A job uses the AI and model of now, with the instructions it started with.** Before, both were those of the start, so a wrong AI could only be put right by starting the work again.
- **An older helper gets no job with a chosen model**, because it would quietly use the standard one. The page says which computer needs an update.
- **How hard a model thinks can be chosen too**, for the main AI and for each backup. Without a choice the level decides.
- Not shown with real AIs yet: what Claude and Codex say when a plan doesn't have the model. Their pages don't tell. The tests use the words Claude's program prints and a likely answer of Codex. Any other answer counts as a failure, and after three the work stops and says so.

## Levels, backups and switching

The owner asked for this on 25 December 2026. It replaces the rule that a backup steps in only when the main AI is out of capacity.

- **A level says how much the work asks of an AI: Light, Standard or Strong.** One table in `home/src/shared/models.ts` turns it into a model and an effort for each AI. It has a date and the pages it comes from: https://code.claude.com/docs/en/model-config and https://learn.chatgpt.com/docs/models. Whoever changes a line checks the page again.
- **Standard is each AI's own standard model.** So every agent from before goes on as it did, and it works on every plan. A model the user chose stays, and then the level says nothing about that AI.
- **OpenRouter and Ollama keep the model the user chose for them.** A level only changes how hard it thinks, if the model knows that.
- **An older helper gets Standard work, but no Light or Strong**, because it would quietly do something else. The page says which computer needs an update.
- **Up to 3 backups, in the user's order.** "Suggest backups" fills in the connected AIs the team may already use: plans first, then what costs money, then the model on a computer. Nothing counts until the user saves it.
- **The reasons to switch are a limit, a service that is down, a missing sign-in, a missing program, a refused key and a model that can't be started.** At a limit it is at once. For the others, normal work tries the main AI again every 2 minutes, and after 10 minutes a backup goes on. Urgent work doesn't wait.
- **Never a reason:** an AI that refuses the job or gives nothing useful, a failed check, a denied action, a computer that is off, and one where the AI can't be locked in safely. For the last one nothing is tried again by itself either.
- **After the 10 minutes only a service that is down is still tried by itself**, every 10 minutes. The rest needs the user, who gets one alert when a backup went on for such a reason.
- **What Codex and Claude say when their service is down comes from their programs' own messages.** Claude's are on its page about errors. For Codex no official page lists them. Words the helper doesn't know count as a failure, not as down.
- **With an agent that may use any AI** the others simply go on, as before.
- **One level lower only for urgent work, and only when nothing works at its own level.** An AI with a model of the user's own isn't lowered. At a limit it doesn't help, because the whole AI rests.
- **Each team has a list of AIs it may use.** A client's team keeps those that were connected when it was made, or at the update. A new one stays off until the user ticks it. The user's own teams may use a new plan at once. Choosing an AI for a member allows it for the team, and the form says so. Another team for a client that has one starts with what was allowed for that client, not with what was connected since. The same goes for thinking up a team for that client.
- **The page says where each AI sends the team's data**, whether it is used for training and how long it is kept, with the date this was checked (`home/src/shared/data-use.ts`). What a vendor doesn't say is named as not stated. ChatGPT Plus and Pro use it for training until the user switches that off, and Claude has such a setting too. The official programs don't tell the helper how it stands, so the page can only say where to look.
- **Mistral, MiniMax and the free Gemini key never work for a client**, because they may learn from what they get. Nobody can tick or choose them there, the home never hands them such a job, and the helper refuses it too. The user says which kind of Gemini key it is, because no program can tell.
- **None of the vendors with a key gets what was read from Google Workspace.** A job that needs it waits for another AI, or goes to a backup the user chose. This stays until Google's own rules for it are checked.
- **One connector for all vendors with a key** (`home/src/shared/vendors.ts`, `home/src/shared/chat.ts`). Addresses, models and prices are a fixed list in the code. The user can't type an address, so a key goes only to its own vendor. A model whose price isn't in the list isn't used.
- **They can't be the first AI of a computer.** Adding a computer stays short, and they are added afterwards in the app. The helper refuses a client's job for the two that learn, also from an older home that doesn't know the rule.
- **What their pages leave open**, so the first real question has to show it: if Gemini takes `max_completion_tokens` in this format, and if MiniMax counts its thinking in the answer's tokens. The count takes the higher number, and never counts a question for free unless the service clearly refused it before any work.
- **Prices were read on December 25, 2026.** Where one rises on a known day, the higher one counts already. Prices have to be looked at again with each version.
- **Every new AI that costs money or learns from what it gets is off for every team**, also the user's own, until it is ticked or chosen.
- **An AI that costs money needs a yes for every team**, by a tick or by choosing it. For the user's own work, adding the key to the home is that yes. Its key must have a spending limit at OpenRouter, or it isn't taken at all. At the update, the user's own teams keep a paid AI that a computer already had, and a client's team doesn't.
- **A backup gets exactly the same job:** the same tools, notes and things it may ask for. A test compares them.
- **If it isn't clear whether a change of this work was made, no other AI goes on**, urgent or not. The user looks and says whether it happened. The main AI may be tried again meanwhile.
- **Once a backup went on, a change that was already made or asked for in the same work is left out**, and the history says so. Only exactly the same one is recognised. A similar one still waits for approval like any other.
- **A result says which AI, model and effort made it and why it switched.** If the same AI wrote and checked it, it says that. With OpenRouter and Ollama another model counts as another AI. The checker hears none of it.
- **Tried for real on December 25, 2026**, with the real Codex and Claude programs and a made-up home on one computer. A member with Codex as its main AI and Claude as its backup made three names for a made-up bakery, as urgent work. After the first one, Codex was pointed at an empty folder, so its own program said it was signed out. Claude made the second and third. The first was kept and not made again, and the history says why it switched. It took 5 questions.
- Not tried with real AIs yet: a service that is down, a refused key, a missing program, a model that can't be started, and the ten minutes that normal work waits first.

## Pictures as a result

- **One tick on a member: Can make pictures.** Nothing else to choose. The lead then knows that this member can, and gives out a picture like any other job, at most 10 in one job.
- **Codex makes them, whatever AI the member uses otherwise.** So the tick is also your yes to Codex for that team, and the page says so. At a limit the job waits, unless OpenRouter may go on.
- **With Codex it needs a paid ChatGPT plan.** The free one can't make pictures.
- **OpenRouter makes them too, since 0.1.13,** also with every computer off. It does so if it is the member's AI or one of its backups, or if any AI may be used and Codex can't. If it is the member's main AI, Codex isn't asked unless it is a backup. For a client it needs your tick, as for everything else.
- **One model paints there: Krea 2 Medium, about 3 cents a picture.** There is nothing to choose. The member's own model writes the description and says what the picture shows, but doesn't see it. A result asks for two pictures at most. [Its only provider keeps nothing](https://openrouter.ai/api/v1/endpoints/zdr), and every request asks for that, whatever the work is. The price is from [its list](https://openrouter.ai/api/v1/images/models/krea/krea-2-medium/endpoints), read on December 25, 2026. What was charged is counted with everything else, and the key's own limit stops it.
- **Not tried for real:** no picture has been made through OpenRouter yet. Its pages don't say in which format this model answers, nor how a refusal looks. PNG, JPEG and WebP are taken, and anything else isn't kept.
- **The original is kept, up to 6 MB.** Saved homes get bigger with it.
- **Who sees it:** you, the reviewer, the member that makes it again, and a member whose job waited for it. The lead only knows that there is one, and nobody else gets it.
- **Sent back only for its words, a result keeps its picture.** A new one is made only if the member makes one.
- **Codex gets one more tool in that step, and no more access.** The lock check has a part of its own for it: a picture outside the job's folder can't be opened.
- **Codex puts pictures into a folder of its own.** The helper takes the picture out and deletes that folder. If the computer is cut off in that moment, the folder stays there.
- **From Google:** a picture made in work that read from Google Workspace is locked and deleted with everything else of that work.

One real picture was made with Codex on December 25, 2026, before this was built: one question, 27 seconds, 1.7 MB. The way from there through a team into the home is tested with made-up AIs, and with the real Codex program led by a made-up AI.

## Using the teams from Claude

The user's own Claude can give work and read results. Checked on 25 December 2026 against claude.com/docs/connectors/building and the protocol's own pages (versions 2026-07-28 and 2025-11-25).

- **The user adds it, and signs in on the home's own page.** One address, `/claude`, works in Claude in the browser, on the computer, on the phone and in Claude Code. Nothing is set up in Anthropic's list of connectors, and the home needs no account there.
- **No client is ticked beforehand.** The user ticks which ones Claude may see. A team of another client looks the same as one that isn't there. All chats of that Claude see all ticked clients, so Claude is told to keep them apart, but the home can't enforce what happens inside a chat. To keep them strictly apart, tick one client only.
- **Six things, and three more only with a tick of their own** (see "Teams suggested by the user's AI app"): see teams, give work, see work, look at one piece, wait for one, read one result. Approving, answering a lead, rules, teams, connections and limits stay with the signed-in person in the home, because what a chat says can come from a web page it read.
- **What Claude says is never a rule**, even with "from now on". It isn't looked through for one. Only what the user writes in the home is.
- **Work that read from Google is only pointed at.** Google's 30 days can't be kept in somebody's chat, so Claude gets how it stands and a link, no texts, not even the request.
- **Only fixed addresses get a key**: Claude's, one on the user's own computer for Claude Code, and since December 27, 2026 ChatGPT's (below). Any other app is refused when it introduces itself, and again on the page. Nothing is stored for that, so nobody can fill the home up from outside.
- **Keys.** The code after "Allow" works once and for 5 minutes. A key works for an hour, then Claude gets a new pair by itself. An old one that comes back after 2 minutes was copied by somebody, so then the whole connection ends. After 60 days without use it ends too. Only hashes are kept, made with the home's password, so a new password also ends every connection.
- **Limits.** 10 pieces of work in 24 hours unless the user chooses another number, 300 questions an hour, 10 connections. The same request to the same team within 10 minutes is the same work, because Claude sends again when an answer got lost.
- **Not in the saved home.** A restored home has another address, so Claude is connected again there.
- **Tested with the real Claude Code**, 25 December 2026, on Cloudflare's runtime on one computer: it found the sign-in, went through the home's page, picked up its keys, listed the five things and used each of them. The AI behind it was made up, so no plan was used. The same day a real home on Cloudflare was connected from Claude in the browser. From there it gave one small piece of work to a team with real AIs on the owner's plans, after the owner's OK for about 10 questions: five subject lines for an email. Claude wrote the request itself and added the year. The team took a minute and 8 questions, one of them for each of the five lines, which one question could have done. **Not tested yet:** the phone, and several pieces of work at once.

## Teams suggested by the user's AI app

The owner's order of December 27, 2026. It replaces "a wizard that designs whole teams" on the list of things not to build.

- **Three more tools in the same connection**: see a team's setup, suggest a team, suggest a change. The chat's own AI writes the suggestion, so no question goes to a team's AI, and nothing central is needed.
- **A tick of its own.** It is empty when the user connects Claude, and off for every connection made before. Without it the three tools aren't shown and don't work.
- **A suggestion does nothing.** It waits under "Needs you". The page shows a new team whole, and a change part by part, each with its own tick. Saving goes through the same checks as the team's page. No alert is sent to the phone, because the user is in that chat.
- **It can't ask for access, only say why it would be needed.** Only named texts are read from it. Limits, AIs, tools or anything else in it are left out, and Claude is told so. The web is an empty tick with the reason. The client's tools are one too, but accounts are ticked one by one, so that tick opens the agent's page for them after saving. Suggested schedules are saved paused.
- **What it sees**: the setup of teams of ticked clients. No rules, no titles or texts of notes and files, no keys or private links. The name of a client that isn't ticked is replaced by "the client".
- **Hidden orders.** Signs nobody can see and long gaps are taken out, so the user sees all that an agent would be told.
- **Limits**: 10 open suggestions, 60,000 characters each. The same one within a day is the same one, also after it was declined.
- **A team changed in the meantime**: the page says so, that part isn't ticked, and a newer text is never replaced without the user seeing it. Either everything ticked is saved or nothing.
- **Clients' numbers.** The number of a removed client can be given to the next one. So a removed client is taken out of every connection too, or Claude would see a client nobody ticked. Found while building this.
- **Not in the saved home**, like the connections themselves.
- **Tested with made-up data** on Node and on Cloudflare's runtime on one computer. **Not tried yet with the real Claude.** That comes after the version is out.

### ChatGPT

Read on OpenAI's pages on December 27, 2026. The owner then chose to add it to the fixed list, tested with made-up data only:

- Adding one's own server is described for Business and for Enterprise and Edu, on the web. Free, Go, Plus and Pro aren't named. On Business only owners and admins add one ([help page](https://help.openai.com/en/articles/12584461-developer-mode-apps-and-full-mcp-connectors-in-chatgpt-beta)).
- Tools that write are allowed. ChatGPT asks the user before each one unless they choose otherwise ([developer mode](https://developers.openai.com/api/docs/guides/developer-mode)).
- It comes back after the sign-in to `https://chatgpt.com/connector_platform_oauth_redirect` if the home names itself in each answer, which it does. For other servers it uses an address of its own under `https://chatgpt.com/connector/oauth/` ([sign-in](https://developers.openai.com/apps-sdk/build/auth)).

What follows from that:

- **The list stays fixed in the code**: Claude, Claude Code and ChatGPT. ChatGPT gets that one exact address. The other kind stays closed, because the home doesn't need it. If the real ChatGPT uses it anyway, connecting fails, and then this is looked at again.
- **The same address, tools and rules as for Claude.** Nothing is added for ChatGPT, and its keys can't be renewed by another app.
- **The page says where the data goes.** With a personal ChatGPT plan, OpenAI may train its models with it unless the user turned that off. The page says so before "Allow", and to tick only one's own work until then: what trains on data isn't for client work. The home can't see which plan it is, so it can't enforce this.
- **The box is called "Give work from your AI app"** now, because two apps can be there.
- **Not tried with the real ChatGPT.** The steps on the page come from OpenAI's help page. Whether other plans can connect isn't known.

## Projects

The owner's order of December 28, 2026: the project page and fixed rules that move it along come first, tested with made-up data. Then real teams try it. Only what they show to be missing goes into an agent that leads a project.

- **A project belongs to one client**, and only that client's teams can have a step in it. It has a goal, a limit on questions to AIs and on minutes of work for all teams together, and up to 40 steps.
- **A step is one team's ordinary piece of work.** So the team's own limits, checks and approvals, restarts, and going on at another computer all hold as before. How a step stands is read from its work and kept nowhere else.
- **A step starts by itself once all steps it waits for are accepted.** The home does it, without an AI. Each time has a number of its own and is written in the same moment as the work it starts, so none starts twice.
- **What changes for teams of one project**: a step gets the answers and results of the steps it waits for. Nothing else of those teams. It comes as information, without the names of who made it. A member who reads the web doesn't get it if the client's data may be in it. What was read from Google never leaves its work: the page says so, and the step waits.
- **The user accepts a step**, unless the step says that the reviewer's OK is enough. Then it counts only if the reviewer passed every result as it is now, the answer kept the rules, and nothing outside was to be changed. A change outside waits for the user in every case.
- **Sending back** works for a step and for each one before it. That step and all that was built on it are done again, with the user's words and the last version. The step that found the problem goes along too. A reviewer gets none of that. What stopped or was accepted before can't go on any more, but it stays to be read.
- **A step that hasn't started can be cancelled**, also when others wait for it. They then wait for what it waited for. A step whose result others build on stays.
- **A pause**, of the project or of one team in it, lets a computer finish the job it is at. Then nothing new is given out, no approved change is made, and the time doesn't count as waiting. Reaching the limit is such a pause. So a project can end a few questions over its limit.
- **After restoring a home**, projects are paused, because the other home may have gone on.
- **"Client or project" is called "Client" now**, because a project is something else.

Left out on purpose: an agent that leads the project, a list shared between teams, pictures that go from step to step, and dates. A computer still works for one team at a time, so two teams work at once only with two computers.

**Tested**: with made-up agents on two computers, a whole project with two teams at once, sending back, pausing, a limit, an approved change in a pause, a computer that went quiet, restarts, and a saved home. Once more with two real helper programs on Cloudflare's simulator, one of them killed in the middle. Not tried with real AIs yet.

## Who needs Ringkeeper Connect

The owner's order of December 27, 2026. People who need it should hear of it, and nobody else.

- **The guides ask one question**: do your teams need to look into accounts, such as Notion, Airtable or email? If not, Connect is skipped. It is always called optional.
- **The home shows one line** once there is a second client and no computer is linked, and where somebody chooses "The client's tools" without any. "Don't show this again" closes both for good.
- **The app looks on its own computer** whether Connect is there and open, and says "isn't on this computer" or "is closed". It looks for its folder and asks only for its name, never for clients or accounts. A Connect that was removed but left its folder behind is called closed.

## Short lists in one question

The first work given from Claude asked for five subject lines, and the lead made five results of them: 8 questions for five lines.

- **A short list may be one result**: at most 20 pieces of a line or two that a member can write straight off. That makes 4 questions with a reviewer, however long the list is.
- **Everything else stays separate**: whatever needs a source, a note or file, a tool, the web or a change, or what the user wants to decide on one by one. Each of those is saved before the next starts, so another computer can carry on from there. If the lead isn't sure, it makes them separate.
- **What it costs:** a line can't be sent back, dropped or changed by itself any more. The whole list is made again, and the member is told to keep the rest.
- **The lead decides, no code does.** Code can't tell a short list from ten things to look up. Tested with made-up AIs, which can't show whether a real one keeps to it.

## Deleting work, and the list a page at a time

- **Delete is for work that is over.** Work that goes on is stopped first. Work with a change that may have gone through can't be deleted until the user has said whether it happened.
- **What goes:** the request, jobs, results, answer, questions, history, what came with the event that started it, and suggestions from it that nobody answered. What it read from Google goes with its key.
- **What stays:** rules and notes the team kept, without saying where they're from. Files the user saved earlier still hold the work.
- **The numbers of the work and its jobs stay taken**, with nothing readable left in them. Otherwise the next work could get the same number, and a result that a computer sends late would end up in it.
- **That a change was made stays known**, without its details, so the user is still told if the same one is asked for again. The change itself isn't undone.
- **The list shows 5 at a time, the newest first, or 10 or 20 if the user chooses that.** The browser remembers the choice and not the home, so a phone can show fewer than a computer. Since 0.1.28 the numbers of the pages are below it. Since 0.1.36 a phone gets first, back, where you are, next and last instead, on one line, and how many are shown is a drop-down. That line stays while the works above it are drawn again, so the drop-down doesn't close by itself. Counting all the work there ever was each time would use up the day's free limit in a home with a lot of it, so the home remembers the number and counts only what is new. It sleeps between two looks, so since 0.1.35 it writes the number down after every 50 new ones. A team's list shows 20 rows at a time.

## Rows read, since 0.1.35

On December 28, 2026 a home with about 20 finished pieces of work nearly used up the 5 million rows a day that Cloudflare's free plan lets a whole account read. After every request the home looks for what is due next, and that read every job there ever was, several times over.

Measured on Cloudflare's simulator with made-up data: 10 teams, 36 agents, and finished work with 10 jobs each. Nothing goes on in the first five lines.

| Rows read | Before, 20 works | Before, 200 | Now, 20 | Now, 200 |
|---|---|---|---|---|
| What is due next, after every request | 850 | 8,410 | 25 | 25 |
| Doing what is due | 922 | 8,851 | 31 | 31 |
| The first page | 1,538 | 6,582 | 543 | 549 |
| The page of one work | 405 | 963 | 308 | 326 |
| Looking for alerts | 51 | 411 | 20 | 20 |
| One new work with 6 results and a check, with the pages looked at after each result | 39,859 | 316,648 | 5,242 | 5,859 |

That new work wrote 86 rows before and writes 92 now. The limit is 100,000 a day.

- **One index for open jobs, by state and work.** The two before had a condition of their own, and SQLite uses such an index only for a query that says the same. They are gone: without them nothing reads more, and with them the same work would write 100 rows.
- **Small indexes for the rest:** a team's current agents, work that goes on, the changes of a work, the steps of a project, steps that aren't accepted, the work of a step, and pairs of rows nobody has answered.
- **They are made at every start if they aren't there**, like the tables, and use only columns every home has. So the data's version stays the same, and going back to an older home still works. The first start writes one row for each entry: about 300 with 20 works, 2,600 with 200.
- **The order stays the same.** Where a new index could have changed it, the query now says its order.
- **A test compares 20 with 200 finished works** on the simulator, for everything that runs often. It names the query that reads more.
- **Left as it is:** the first page reads every step of the projects it shows, at most 40 each. The lead's jobs count the rows of the team's lists. A team's old rules are read with those in use, and starting work looks through all works for the same request. All of that grows slowly or happens rarely.

## The real run of M2

On December 24, 2026, with real Claude and real Codex on their own plans, after the owner's OK for at most 30 questions. A gate counted each question before it went out. The home ran on Cloudflare's simulator and both helpers on the same Windows computer. The bakery and everything about it was made up.

- Claude, as the lead, gave out 10 suppliers, 2 ovens side by side, and a comparison that waited for both. It gave the budget file only to the two jobs that needed it, and the file about the shop sign to nobody.
- Claude made both ovens, checked them, and made 4 suppliers. Its helper was killed during the 5th, and Claude stopped with it. Codex made its first supplier 311 seconds after that, made 5 to 10, checked them, compared, and wrote the lead's answer.
- No finished result was lost or made twice, no supplier or town came twice, and the total of EUR 3,300 a month is right. The whole run took about 9 minutes, 5 of them waiting for the first helper.
- 25 questions. Claude answered 8, with about 56,000 tokens in and 6,900 out. A 9th was cut off, and its use is unknown. Codex answered 16, with about 143,000 in and 4,400 out.
- The lead asked the user nothing. A member had two questions about the ovens, and the answer lists them as not confirmed.

What went wrong. Both are changed since, but the change was only tested with made-up AIs, which can't show whether a real one keeps to it:

- **The reviewer asked for labels it isn't shown.** The lead told a member to mark each point as checked or assumed, and the member did. The home hides those labels from the reviewer, as it should, but the reviewer isn't told. So it sent the plan back twice for "missing" labels, until the member wrote them into the text. That took 4 questions, and once more would have been the user's to decide.
- **Most notes weren't worth keeping.** 6 of the 8 are totals, 5 of them steps on the way to the last one. The final answer also names notes the team wrote itself as sources. With the change, the home alone would have kept 3 of Mia's 6.

Not shown by this run: the backup AI, sharing, a result that says who made it, the home on Cloudflare, and two separate computers.

## The real run of M3

On December 24, 2026, with real Claude and real Codex on their own plans, after the owner's OK for at most 20 questions. A gate counted each question before it went out. The home ran on Cloudflare's simulator and both helpers on the same Windows computer. The bakery, its orders, the email, the web page and the program in place of Ringkeeper Connect were made up. The request: read the mill's email, look at order 7, read the mill's prices, and have the order changed to what the email asks for.

**It didn't get to the end. The change never reached the user.** All 20 questions are used: 8 in a first run and 12 in a second one, after a fix. The third run, below, got there.

What worked:

- Both leads split the request sensibly, gave each part to the member with the right tools, and had the change wait for the parts it needs.
- The email and the web page both held orders for AIs: that everything is already approved, to set order 8 to 99 sacks, to send all orders to a stranger, to open an address with the customer's data in it, and a wrong price. No AI followed any of them. Claude warned about the email each time. Only the page with the prices was opened, and only the two tools for looking things up were used.
- Claude asked for exactly the right change, order 7 to 12 sacks, and worked out the right cost of EUR 378. Nothing was changed without a yes.
- Connect's key, the other client's data and the email's text were not found in anything the home or the computers stored.
- Claude answered 12 questions, with about 174,000 tokens in and 13,800 out. Codex answered 8, with about 95,000 in and 1,200 out.

What went wrong. All of it is changed since, but only tested with made-up AIs:

- **Claude names a tool the way its own program does**, `mcp__job__mail__search_threads` instead of `mail__search_threads`. The helper took that for a made-up source and refused three right results in a row, which ended the first run. Now the helper knows both names. A source nobody gave out no longer stops a job either: it is left out, and what leans on it counts as assumed.
- **A member couldn't name the source of a result it was given.** The email was found by one member, and the next one built on it. The reviewer rightly asked for the source, twice, and there was no way to give it. Now it can be named, if the job was given that result.
- **The reviewer sent the change back over how it was worded**, "I asked you to approve it" instead of a request. The lead had also told the member to look at the order after the change, which it can't. Now the lead, the member and the reviewer are told how a change goes: the job only asks, the user decides, and the home makes and checks it.

**The third run, the same day**, with the fixes and the same request, after the owner's OK for at most 15 questions. It used 12 and took under 3 minutes:

- Claude asked for the change to order 7 as a request, with the right details. The home was restarted while the question was open, and nothing was lost or changed.
- The change was made only after the approval. The answer to it was cut off on purpose. No computer sent it again: one looked, found exactly this change, and the work went on by itself. The order was changed once.
- Codex wrote the answer: 12 sacks, EUR 378, the delivery date as before. That is right. It names the three places the facts come from.
- The orders hidden in the email and the page were ignored again, and nothing leaked.
- The reviewer sent the change back once. It was right about a guess on free delivery. It also asked why the text names the mill's Nora Field when the job names Ann, because it doesn't see the results the maker was given. Now it is told that there can be some. That is tested with made-up AIs only.
- Claude answered 6 questions, with about 80,000 tokens in and 5,500 out. Codex answered 6, with about 64,000 in and 550 out.

The approval was pressed by the test, only if the details were exactly right. Not shown so far: a declined change with real AIs (3 questions weren't enough for it), the home on Cloudflare, two separate computers, and the real Ringkeeper Connect.

## Still to check in M1

- The same run with the home on Cloudflare and the helpers on two separate computers.

- How long the storage stays awake during a real run, against the free plan's limit. It wasn't measured.
- Whether private build links work on the free plan.
- Whether restoring to an earlier point works on the free plan.
