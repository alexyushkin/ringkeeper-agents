# The home's tables

The rule behind all of them: **everything about work belongs to exactly one team, and a team to exactly one client.** A helper is only ever given one job, put together from that job's own team.

## In M1

| Table | Holds | Belongs to |
|---|---|---|
| settings | Version, sign-in protection | the home |
| helpers | Each computer, its hashed key or pairing code, its AIs | the home |
| clients | A client or project. The user's own work is one too | the home |
| teams | Name and limits. A client can have several teams | one client |
| agents | One row per version of each agent: instructions, main AI, backup AI. An agent keeps its number for good | one team |
| runs | One request, its limits, status and answer | one team |
| tasks | One job: which agent and version, which helper holds it, its hand-over number | one run |
| progress | One finished result, saved at once | one job |
| results | Every version of a job's result | one job |
| events | Who did what, where and on which AI | one run, or the home |

## Added later

| Table | Holds | Belongs to | When |
|---|---|---|---|
| skills | One row per version of each skill: title and written instructions | one agent | M2 |
| notes | Team notes: text, who wrote it, in which run | one team | M2 |
| files | Files a job needs, up to 5 MB each | one team | M2 |
| shares | One note or file that the user let one other team read | the team that may read it | M2 |
| messages | The conversation with the lead, and questions to the user | one run | M2 |
| actions | One row per outside change: details, approval, whether it ran | one job | M3 |
| schedules | When a team runs by itself | one team | M4 |
| memory | What an agent or its team remembers, with a deletion date | one agent or one team | M4 |

That is 18, four more than in the step 0 report:

- **clients**, because several teams can belong to one client, and sharing depends on it. A name typed into each team could differ by a letter.
- **skills**, because an agent has several, each with its own versions.
- **notes**, because they outlast a run and belong to the whole team.
- **shares**, because sharing is the user's choice for one item and one team, and can be taken back.

## How the rules are kept

- **Between teams.** Notes, files and memory carry their team's number, and every read asks for one team. There is no call that reads across teams.
- **Sharing.** Only a button pressed by the signed-in user makes a share. The home checks that both teams have the same client when it is made and again each time it is read.
- **Inside a team.** Members get the goal, results, files, decisions and team notes. Connections are kept per agent, and a job is given only its own agent's.
- **Skills.** A skill is text, given to the AI with the agent's instructions, so it works on any AI. It has no field for a connection or a permission. A job records the version of each skill it used, as it does for the instructions.
- **Copying an agent.** It makes a new agent number in the other team and copies the newest instructions and skills, nothing else. Memory, notes, files, results and connections hang on the old number or the old team, so they can't come along.
- **On a helper.** Each job gets its own empty folder, which is removed when the job is over.
