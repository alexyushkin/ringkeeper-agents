// A made-up home that was used for a while: 10 teams with 36 agents, and as much finished work as a test wants.
import type { Row, Sql, Value } from "../src/core.ts";

const put = (sql: Sql, table: string, row: Record<string, Value>): Row[] => sql(`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`, ...Object.values(row));
const RESULT = JSON.stringify({ title: "Supplier", text: "A made-up supplier.", points: [], sources: [], decisions: [], questions: [] });

/** The home has only its first team so far. */
export function moreTeams(sql: Sql): void {
  const [{ client_id, limits }] = sql("SELECT client_id, limits FROM teams WHERE id = 1");
  let agent = Number(sql("SELECT MAX(id) AS id FROM agents")[0].id);
  for (let team = 2; team <= 10; team++) put(sql, "teams", { id: team, client_id, name: `Team ${team}`, limits });
  for (let i = 0; agent < 36; i++) {
    const role = i < 9 ? "lead" : i < 18 ? "reviewer" : "member";
    put(sql, "agents", { id: ++agent, version: 1, team_id: 2 + (i % 9), name: `Agent ${agent}`, role, current: 1, instructions: "Do your job.", main_ai: "any" });
  }
}

/** So many pieces of finished work with 10 jobs each, and one row of everything else that work leaves behind. Nothing of it is open. */
export function finishedWork(sql: Sql, runs: number, now: number): void {
  const at = now - 90 * 86_400_000, [{ limits, client_id }] = sql("SELECT limits, client_id FROM teams WHERE id = 1");
  const from = Number(sql("SELECT COALESCE(MAX(id), 0) AS id FROM runs")[0].id);
  if (!from) {
    put(sql, "lists", { team_id: 2, id: 1, name: "Suppliers", columns: JSON.stringify([{ id: 1, name: "Name" }]), by_column: 1, kind: "text", country: "US", client: 0, made_at: at });
    put(sql, "starts", { id: 1, team_id: 1, request: "Go on", per_day: 20, paused: 1, made_at: at });
  }
  for (let run = from + 1; run <= from + runs; run++) {
    const team = 1 + (run % 10), agents = sql("SELECT id FROM agents WHERE team_id = ? ORDER BY id", team).map((a) => a.id);
    // Every fifth stopped early, and the lead's last answer was written.
    put(sql, "runs", { id: run, team_id: team, once: `history-${run}`, request: "Find made-up suppliers", limits, status: run % 5 ? "done" : "limit", answer: "Here they are.", started_at: at, ended_at: at, counted_to: at,
      ending: run % 5 ? null : JSON.stringify({ to: "limit", note: "", until: at }) });
    for (let k = 0; k < 10; k++) {
      const task = run * 10 + k, kind = k === 0 ? "lead" : k === 9 ? "review" : "member";
      put(sql, "tasks", { id: task, run_id: run, agent_id: agents[k % agents.length], agent_version: 1, kind, title: `Job ${k}`, instructions: "Find them.", items: kind === "member" ? 2 : 1, status: "done", created_at: at, ended_at: at, helper_id: 1 });
      put(sql, "took", { task_id: task, k: 1, n: 0, version: 0, handover: 1, helper_id: 1, ai: "Claude", model: "", effort: "", ended: "ok", at });
      if (kind === "lead") put(sql, "results", { task_id: task, version: 1, data: JSON.stringify({ do: "answer", text: "Here they are." }), made_at: at });
      if (kind !== "member") continue;
      for (const n of [1, 2]) {
        put(sql, "progress", { task_id: task, n, version: 1, state: "ok", handover: 1, helper_id: 1, ai: "Claude", item: RESULT, saved_at: at });
        put(sql, "checks", { task_id: task, n, version: 1, k: 1, by_whom: "reviewer", agent_id: agents[0], verdict: "ok", notes: "", made_at: at });
      }
    }
    for (let n = 1; n <= 5; n++) put(sql, "events", { run_id: run, n, at, text: "Something happened." });
    put(sql, "questions", { run_id: run, n: 1, task_id: run * 10, question: "Which town?", answer: "Any.", asked_at: at, answered_at: at });
    put(sql, "actions", { id: run, run_id: run, task_id: run * 10 + 1, n: 1, client_id, tool: "shop__order", source: "Shop", details: "{}", why: "", status: "done", asked_at: at, ended_at: at, mark: `mark-${run}` });
    put(sql, "looks", { action_id: run, tool: "shop__orders", input: "{}" });
    put(sql, "google", { run_id: run, client_id, since: at, key: "", gone_at: at, dropped: 1 });
    put(sql, "rules", { team_id: team, id: run, text: `Rule ${run}`, source: "user", status: "replaced", made_at: at, run_id: run });
    put(sql, "arrivals", { start_id: 1, n: run, mark: `event-${run}`, details: "", at, run_id: run, began_at: at });
    // Each project has 20 steps. The first one is finished, and the user deleted the others.
    const project = Math.ceil(run / 20), removed = project > 1 ? 1 : 0;
    if (run % 20 === 1) put(sql, "projects", { id: project, client_id, name: "A footbridge", goal: "A 3D model of it", minutes: 60, questions: 100, paused: removed, removed, made_at: at });
    put(sql, "steps", { id: run, project_id: project, place: run, title: `Step ${run}`, request: "Do it", done_when: "", team_id: team, run_id: run, accepted_at: at, accepted_by: "user", removed });
    put(sql, "step_tries", { step_id: run, n: 1, run_id: run, details: "", from_runs: "[]", at });
    put(sql, "list_rows", { team_id: 2, list_id: 1, id: run, cells: "{}", same_key: `s${run}`, name_key: `n${run}`, reviewed: 1, run_id: run, changed_at: at });
    if (run > 1) put(sql, "list_pairs", { team_id: 2, list_id: 1, a: run - 1, b: run, answer: "other", at });
  }
}
