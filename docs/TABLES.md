# The home's tables

The rule behind all of them: **everything about work belongs to exactly one team, and a team to exactly one client.** Each job a helper gets is put together from that job's own team, and a helper never works for two teams at the same time.

## In M1

| Table | Holds | Belongs to |
|---|---|---|
| settings | Version, sign-in protection, the locked keys for the home's own work, their limits and what each has spent, the notes about AI models as they were last read, which lines about them were closed, and how many pieces of work there are | the home |
| helpers | Each computer, its hashed key or pairing code, its AIs, the models they have, what is wrong with them, since when and when that is tried again, and which are out of capacity until when | the home |
| clients | A client. The user's own work is one too | the home |
| teams | Name, limits and the AIs it may use. A client can have several teams | one client |
| agents | One row per version of each agent: instructions, level, main AI and its backups in order, with the model and effort chosen for each, and whether it can make pictures. An agent keeps its number for good | one team |
| runs | One request, its limits, time worked and waited, status and answer. While work that stopped early waits for its last answer, also why it stopped | one team |
| tasks | One job: which agent and version, which helper holds it, its hand-over number, which computers it failed on, which jobs must be finished first, and which AI does it | one run |
| progress | Every version of each result, saved at once, and where it stands: new, passed, sent back, dropped, or waiting for the user | one job |
| results | Every version of a job's result, and who made it: an agent, or the user by editing | one job |
| events | Who did what, where and on which AI | one run, or the home |

## In M2 so far

| Table | Holds | Belongs to |
|---|---|---|
| skills | One row per version of each skill: title and written instructions. Stored under its agent, so it can't be read without naming the agent | one agent |
| proposals | A team that was thought up from a description: the work that did it, the answer, and the team you made of it | one client, through its work |
| rules | Team rules, rules for one member, and things you said that may be a rule: the text, who sees it, where it came from and when, its status, and which rule it replaced. For a writing rule, also what the home itself checks and what you really wrote. Stored under its team | one team, and one agent if it's that agent's own |
| checks | What was said about one version of a result: the verdict and notes of the home's own check, the reviewer or the user | one job |
| questions | What the lead asked the user in a run, and the answer | one run |
| documents | Notes and files: the name, the text, and who wrote it in which run, or that the user did. What came with one request names that run in only_run: only that work gets it, and it goes with it. A removed one keeps only its number | one team |
| shares | One note or file that the user let one other team read | the team that may read it |
| pictures | The picture itself, for a row in documents that says what it shows | one team |

Each job has a list of what it was given: the versions of its agent's skills, the rules that were in use, and the notes and files the lead chose for it. Changing or removing a skill or rule later doesn't change a job already given out. Notes and files are facts, so a job gets the text as it is when a computer takes the job, and nothing that was removed or taken back since. Teams can be removed, but their finished work stays.

## In M3 so far

| Table | Holds | Belongs to |
|---|---|---|
| links | What one computer can reach for one client in Ringkeeper Connect, as it last said: what the client is called there, the names of the tools, and what is wrong | one computer and one client |
| agent_tools | Tools the user ticked one by one for an agent, before 0.1.5, or only "web" for one that reads the web | one agent |
| agent_accounts | The accounts the user ticked for an agent, and what is switched off in each | one agent |
| accounts | What each account can do, as last seen, and what the user hasn't been told yet | one client |
| agent_asks | The tools with which an agent may ask the user for a change | one agent |
| agent_saves | Of those, the saves that go in without a question. In no file, so a restored home asks for each again | one agent |
| actions | One row per change to a client's live tools: the exact details, the approval, which computer made it, and what became of it | one job |
| uses | Which tools a job used, how often, how often that failed, and how many keys or passwords of which kind were hidden from the AI | one job |
| ties | The only computers for an agent, or for one connection of a client | one agent, or one client |
| looks | Where a change would show, whether it was there just before, and what was found after a lost answer | one change |
| schedules | When a team starts by itself and with which request, when that is due next, and the last work it started | one team |
| starts | What else starts a team, a private link or another team being done: the user's request, how often it may start in 24 hours, and a hash of the link's key, never the link itself. Or which team it starts after, and whether that one's answer goes along | one team |
| arrivals | One row per event: what was sent, how the same one is known again, and the work it started. Without work it waits in line | one start |
| google | That a run may have read from Google, since when, what its key is called, and whether its texts were deleted. The key itself is in Workers KV, not in any table | one run |
| phones | Each phone or browser that gets alerts: its address at the browser's maker and its keys, or why it gets none any more | the home |
| alerts | What the user is told on the phone: one row for each problem that is open now, what was told of it, and who still has to get it. No text of the work | the home |
| apps | Each Claude or ChatGPT the user let in: which clients it may see, how much work it may give in 24 hours, whether it may suggest teams, and hashes of its keys, never the keys. A disconnected one stays, so its number is never used again | the home |
| given | The work each of them gave, to know the same request again and to count | one of them |
| suggestions | A team or a change that the user's AI app suggests, until the user decides. Then its text is emptied, and a day later it goes | one client |

## Added later

| Table | Holds | Belongs to | When |
|---|---|---|---|
| messages | The conversation with the lead, and the user's comments on a piece of work | one run, and the piece it's about | M2 |
| made | A picture an agent made, in parts, for one version of a result | one job | 0.1.9 |
| took | What one question to an AI took: which AI, model and effort, how it ended, how long, how many tokens and what it cost, where that is known. Numbers only | one job | 0.1.19 |
| lists | A team's list: its columns, by which one the same thing is known again, and whether it can hold the client's data | one team | 0.1.18 |
| list_rows | One thing in it: the value that counts in each column, with its mark, source and dates. Of a deleted one, only what tells that it was there | one list | 0.1.18 |
| list_values | What was in a column before, and what another source says | one row | 0.1.18 |
| list_pairs | Two rows that may be the same thing, and what the user answered | one list | 0.1.18 |
| projects | A goal for several teams of one client, its limits, and what is paused | one client | 0.1.30 |
| steps | One step: its team, the task, when it counts as done, what it waits for, the work it has now, and who accepted it | one project | 0.1.30 |
| step_tries | Each time a step was started, and what came along from the steps before it | one step | 0.1.30 |

Saving a home to a file adds no table, and neither does the home's own work: to the tables it is one more computer, without a key of its own. How far restoring is, is one line in settings.

That is 43, twenty-nine more than in the step 0 report. "rules" takes the place of "memory". The new ones:

- **clients**, because several teams can belong to one client, and sharing depends on it. A name typed into each team could differ by a letter.
- **skills**, because an agent has several, each with its own versions.
- **checks**, because several checkers can judge the same version, and none may see another's verdict before giving its own.
- **documents**, because notes outlast a run and belong to the whole team. Files are kept, listed on jobs and shared in the same way, so both are in one table.
- **made**, apart from progress, because a picture is far bigger than a text and is only read when somebody looks at it.
- **questions**, because the work waits for each one until it is answered.
- **links** and **agent_tools**, because what a computer has and what an agent may use are two different things, and only the user decides the second.
- **agent_accounts** and **accounts**, because one tick stands for whatever an account can look up, and the home can only tell what is new if it knows what was there.
- **agent_asks**, apart from agent_tools, so that nothing ticked for asking can ever be used without asking.
- **agent_saves**, apart from agent_asks, because only the user's own tick may put something there, never an AI app or a file.
- **actions**, because a change to a live service has to be known for certain, whatever becomes of the job. The details in a row are never changed: other details are another row, with a question of their own.
- **looks**, apart from actions, because a row there is the change itself and never holds how it is checked.
- **google**, because the 30 days, the key and the deletion belong to the whole run, and have to be known after its texts are gone.
- **ties**, because where something may run is the user's choice, and has to stay when the agent's instructions change or its computer is removed.
- **phones** and **alerts**, because a device outlasts any work, and because a problem is told once however often the home looks at it.
- **starts** and **arrivals**, apart from schedules, because an event has details, can come twice and can wait in line. A time has none of that.
- **apps** and **given**, because an AI app signs in like nobody else here: with keys that change every hour, for some clients only.
- **suggestions**, apart from teams, because one is only a text until the user saves it.
- **uses**, because which tools a job used, and what was hidden from the AI, is for the user only. In the job itself it could reach a reviewer.
- **took**, apart from progress, because a question that failed took something too and leaves no result. It is for comparing AIs later.
- **lists**, **list_rows**, **list_values** and **list_pairs**, apart from notes, because code compares, filters and updates single values, and because the user's answers and deleted rows have to outlast every piece of work.
- **shares**, because sharing is the user's choice for one item and one team, and can be taken back.

## How the rules are kept

- **Google's 30 days.** Every text of a run in the table google is stored locked, in every table that has texts of a run. `PLACES` in `home/src/google.ts` lists them, and a test looks through the whole storage for any that is missing.
- **Between teams.** Notes, files and rules carry their team's number, and every read asks for one team. The only way to another team's note or file is through a share.
- **Sharing.** Only a button pressed by the signed-in user makes a share. The home checks that both teams have the same client when it is made and again each time it is read.
- **Inside a team.** Every member gets the team rules. An agent's own lessons go only to that agent. Everything else a member gets is listed on its job (a new column on tasks in M2), and the home sends nothing that isn't on the list. Connections are kept per agent, and a job is given only its own agent's. The job lists the names of its tools, and the helper gives it no others.
- **Checkers.** The home builds a checker's job from the work, its sources, the job and the team rules. Who made it, on which AI, the notes agents wrote, the "checked" labels and other verdicts are separate fields, so they are left out by never being read. The lead can't add anything to it.
- **Learning.** A rule in use comes from the user: stated, or a suggestion the user accepted. Each rule keeps its source, so "where did this come from" always has an answer. A replaced rule is kept until its Undo is no longer offered, so Undo can bring it back. A comment on one piece of work is a message about that piece, not a rule.
- **What a rule can't do.** It is text for the AI, like a skill. Connections, approvals, limits and what a checker sees are stored elsewhere, and nothing reads them from a rule.
- **Skills.** A skill is text, given to the AI with the agent's instructions, so it works on any AI. It has no field for a connection or a permission. A job records the version of each skill it used, as it does for the instructions.
- **Copying an agent.** It makes a new agent number in the other team and copies the newest instructions and skills, nothing else. Rules and lessons, notes, files, results and connections hang on the old number or the old team, so they can't come along.
- **On a helper.** Each job gets its own empty folder, which is removed when the job is over.
