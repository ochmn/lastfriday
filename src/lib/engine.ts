import "server-only";
import { createHash } from "node:crypto";
import { team } from "./agents";
import { fallbackQuestion } from "./agents/fallback";
import { check, leaksSealedResult } from "./checker";
import { db, newId } from "./db";
import { record, StandInGateway } from "./gateway";
import { applyOps, rejectEdit } from "./guards";
import {
  TASK_KEYS,
  type EditOp,
  type NoteLine,
  type PeriodKey,
  type Signal,
  type Submission,
  type TaskKey,
  type TaskStatus,
} from "./types";
import { HOLDOUT_PERIOD, INITIAL_NOTES, LEAVER, PERIOD_LABEL, REHEARSAL_PERIOD, TASKS } from "./world/company";
import { DOCUMENTS, linkHandles, mentionedHandles } from "./world/documents";

const ATTEMPT_TIMEOUT_MS = 100_000;
const LEASE = "5 minutes";
const MAX_ATTEMPTS_PER_REHEARSAL = 90;
const MAX_ANSWERS_PER_REHEARSAL = 40;
const MAX_REHEARSALS_PER_DAY = 2_000;
const MAX_REHEARSALS_PER_VISITOR = 100;
/** Share of the daily model allowance that one visitor may use, so one script cannot end the demo for everyone. */
const VISITOR_SHARE = 0.25;

/** An error whose message is safe and useful to show on screen. */
export class UserError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

export type NotesVersion = { version: number; lines: NoteLine[]; next_line: number };

/* ------------------------------------------------------------------ setup */

/** `address` is only ever stored as a hash, and only to share the daily allowance fairly. */
export async function createRehearsal(address: string | null = null): Promise<string> {
  const sql = await db();
  const visitor = address ? createHash("sha256").update(`lastfriday:${address}`).digest("hex").slice(0, 24) : "";
  const [{ count, mine }] = await sql.query<{ count: number; mine: number }>(
    `select count(*)::int as count, (count(*) filter (where visitor = $1))::int as mine
     from rehearsals where created_at > now() - interval '1 day'`,
    [visitor],
  );
  if (visitor && mine >= MAX_REHEARSALS_PER_VISITOR) throw new UserError("You have started too many rehearsals today. Try again tomorrow.", 429);
  if (count >= MAX_REHEARSALS_PER_DAY) throw new UserError("Too many rehearsals were started today. Try again tomorrow.", 429);
  const id = newId("r");
  await sql.query(`insert into rehearsals (id, visitor) values ($1, $2)`, [id, visitor]);
  await sql.query(
    `insert into notes (rehearsal_id, version, lines, next_line, reason) values ($1, 1, $2::jsonb, $3, 'Handover as written')`,
    [id, JSON.stringify(INITIAL_NOTES), INITIAL_NOTES.length + 1],
  );
  await sql.query(`insert into task_runs (rehearsal_id, task) select $1, unnest($2::text[])`, [id, [...TASK_KEYS]]);
  return id;
}

export async function latestNotes(rehearsalId: string): Promise<NotesVersion> {
  const sql = await db();
  const [row] = await sql.query<NotesVersion>(
    `select version, lines, next_line from notes where rehearsal_id = $1 order by version desc limit 1`,
    [rehearsalId],
  );
  if (!row) throw new UserError("This rehearsal does not exist.", 404);
  return row;
}

export const relevant = (lines: NoteLine[], task: TaskKey) =>
  JSON.stringify(lines.filter((n) => n.task === null || n.task === task).map((n) => [n.id, n.text]));

/** Append-only versions. A primary-key clash means someone else saved first, so re-apply on top. */
async function commitNotes(
  rehearsalId: string,
  reason: string,
  change: (current: NotesVersion, nextVersion: number) => NoteLine[],
): Promise<void> {
  const sql = await db();
  for (let tries = 0; tries < 5; tries++) {
    const current = await latestNotes(rehearsalId);
    const version = current.version + 1;
    const lines = change(current, version);
    const highest = Math.max(current.next_line - 1, ...lines.map((n) => Number(n.id.slice(1))));
    const saved = await sql.query(
      `insert into notes (rehearsal_id, version, lines, next_line, reason) values ($1,$2,$3::jsonb,$4,$5)
       on conflict do nothing returning version`,
      [rehearsalId, version, JSON.stringify(lines), highest + 1, reason],
    );
    if (saved.length) return;
  }
  throw new UserError("The notes were being changed by someone else. Try again.");
}

/* -------------------------------------------------------------- rehearsal */

const NO_ATTEMPTS_LEFT = "This rehearsal has used all its attempts. Start a new one.";

/** Jobs whose answer is being turned into a note now. After two minutes the writer is taken to have died. */
export async function draftingTasks(rehearsalId: string): Promise<TaskKey[]> {
  const sql = await db();
  const rows = await sql.query<{ task: TaskKey }>(
    `select distinct q.task from questions q
     where q.rehearsal_id = $1 and q.status = 'answered' and q.answered_at > now() - interval '2 minutes'
       and not exists (select 1 from edits e where e.question_id = q.id and e.created_at >= q.answered_at)`,
    [rehearsalId],
  );
  return rows.map((r) => r.task);
}

/** The requested jobs, except those with a drafted note: running those would throw the answer away. */
export async function jobsToRun(rehearsalId: string, wanted: readonly TaskKey[] = TASK_KEYS): Promise<TaskKey[]> {
  const sql = await db();
  const pending = await sql.query<{ task: TaskKey }>(
    `select distinct task from edits where rehearsal_id = $1 and status = 'pending'`,
    [rehearsalId],
  );
  const waiting = new Set([...pending.map((p) => p.task), ...(await draftingTasks(rehearsalId))]);
  const jobs = wanted.filter((key) => !waiting.has(key));
  if (jobs.length === 0) throw new UserError("Approve or reject the drafted note first.");
  return jobs;
}

/** Marks jobs as running and returns a token per job, so a stale worker cannot overwrite a newer one. */
export async function claimTasks(rehearsalId: string, tasks: readonly TaskKey[]): Promise<{ task: TaskKey; token: string }[]> {
  const sql = await db();
  await latestNotes(rehearsalId);
  const [{ attempts_started }] = await sql.query<{ attempts_started: number }>(
    `select attempts_started from rehearsals where id = $1`,
    [rehearsalId],
  );
  if (attempts_started >= MAX_ATTEMPTS_PER_REHEARSAL) throw new UserError(NO_ATTEMPTS_LEFT, 429);
  const claimed: { task: TaskKey; token: string }[] = [];
  for (const task of tasks) {
    const token = newId("run");
    const rows = await sql.query(
      `update task_runs set status = 'running', error = null, run_token = $3, lease_until = now() + interval '${LEASE}'
       where rehearsal_id = $1 and task = $2 and (status <> 'running' or lease_until < now()) returning task`,
      [rehearsalId, task, token],
    );
    if (rows.length) claimed.push({ task, token });
  }
  return claimed;
}

export async function runClaimed(rehearsalId: string, claimed: { task: TaskKey; token: string }[]): Promise<void> {
  await Promise.all(
    claimed.map(async ({ task, token }) => {
      try {
        await rehearse(rehearsalId, task, token);
      } catch (error) {
        if (!(error instanceof UserError)) console.error(`[lastfriday] ${task} failed`, error);
        const message = error instanceof UserError ? error.message : "The rehearsal stopped before it finished. Run it again.";
        await finish(rehearsalId, task, token, "error", message);
      }
    }),
  );
}

async function finish(rehearsalId: string, task: TaskKey, token: string, status: TaskStatus, error: string | null = null) {
  const sql = await db();
  await sql.query(
    `update task_runs set status = $4, error = $5, lease_until = null where rehearsal_id = $1 and task = $2 and run_token = $3`,
    [rehearsalId, task, token, status, error],
  );
}

async function ownsRun(rehearsalId: string, task: TaskKey, token: string): Promise<boolean> {
  const sql = await db();
  const rows = await sql.query(
    `select 1 as ok from task_runs where rehearsal_id = $1 and task = $2 and run_token = $3 and status = 'running'`,
    [rehearsalId, task, token],
  );
  return rows.length > 0;
}

async function rehearse(rehearsalId: string, task: TaskKey, token: string): Promise<void> {
  const notes = await latestNotes(rehearsalId);
  const notesChanged = async () => relevant((await latestNotes(rehearsalId)).lines, task) !== relevant(notes.lines, task);

  // The newer month finds the gaps. The older one catches notes that only fit the newer.
  for (const period of [REHEARSAL_PERIOD, HOLDOUT_PERIOD]) {
    const attempt = await runAttempt(rehearsalId, task, period, notes);
    if (!(await ownsRun(rehearsalId, task, token))) return;
    // Closed only now, so a run that fails to start leaves the open question in place.
    await closeOpenItems(rehearsalId, task);
    if (await notesChanged()) return finish(rehearsalId, task, token, "ready");
    if (attempt.signal.kind === "matched") continue;

    const blocked = attempt.signal.kind === "blocked";
    if (blocked) await requestAccess(rehearsalId, task, [...attempt.denied], notes.lines);
    else await askLeaver(rehearsalId, task, period, notes.lines, attempt.signal, attempt.submission);
    // Writing that took a model call. If the notes moved on meanwhile, it asks about old notes.
    if (await notesChanged()) {
      await closeOpenItems(rehearsalId, task);
      return finish(rehearsalId, task, token, "ready");
    }
    return finish(rehearsalId, task, token, blocked ? "access" : "question");
  }
  await finish(rehearsalId, task, token, "proven");
}

async function runAttempt(rehearsalId: string, task: TaskKey, period: PeriodKey, notes: NotesVersion) {
  const agents = team();
  const sql = await db();
  if (agents.mode === "live") await spendDailyAllowance(rehearsalId);
  // Counted before the model is called, so attempts that fail or time out count too.
  const started = await sql.query(
    `update rehearsals set attempts_started = attempts_started + 1 where id = $1 and attempts_started < $2 returning id`,
    [rehearsalId, MAX_ATTEMPTS_PER_REHEARSAL],
  );
  if (started.length === 0) throw new UserError(NO_ATTEMPTS_LEFT, 429);

  const attemptId = newId("a");
  const lines = notes.lines.filter((n) => n.task === null || n.task === task);
  const gateway = new StandInGateway({ rehearsalId, attemptId, task, period, notes: lines });
  const startedAt = performance.now();
  const tokens = await agents.standIn({
    task: TASKS[task],
    period,
    notes: lines,
    gateway,
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
  });
  const { signal, comparison } = check({
    task,
    period,
    submission: gateway.submission,
    notes: lines,
    openedRefs: gateway.openedRefs,
    accessDenied: gateway.deniedDocuments.size > 0,
  });
  await sql.query(
    `insert into attempts (id, rehearsal_id, task, period, note_version, signal, comparison, submission, tokens, ms)
     values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10)`,
    [
      attemptId, rehearsalId, task, period, notes.version,
      JSON.stringify(signal),
      comparison && JSON.stringify(comparison),
      gateway.submission && JSON.stringify({ ...gateway.submission, opened: [...gateway.openedRefs] }),
      tokens,
      Math.round(performance.now() - startedAt),
    ],
  );
  await record(rehearsalId, {
    task,
    attemptId,
    actor: "Checker",
    action: "compare with sealed result",
    target: signal.kind.replaceAll("_", " "),
    detail: `${PERIOD_LABEL[period]}, notes v${notes.version}`,
  });
  return { signal, submission: gateway.submission, denied: gateway.deniedDocuments };
}

export function dailyLimit(raw = process.env.DAILY_ATTEMPT_LIMIT): number {
  const value = Number(raw);
  return raw?.trim() && Number.isFinite(value) ? Math.max(0, value) : 600;
}

/** One attempt or one drafted note costs one unit, for the visitor first and then for everyone. */
async function spendDailyAllowance(rehearsalId: string) {
  const sql = await db();
  const [{ visitor }] = await sql.query<{ visitor: string }>(`select visitor from rehearsals where id = $1`, [rehearsalId]);
  const limit = dailyLimit();
  const spend = async (scope: string, most: number, message: string) => {
    const [{ calls }] = await sql.query<{ calls: number }>(
      `insert into daily_usage (day, scope, calls) values (current_date, $1, 1)
       on conflict (day, scope) do update set calls = daily_usage.calls + 1 returning calls`,
      [scope],
    );
    if (calls > most) throw new UserError(message, 429);
  };
  if (visitor) await spend(visitor, Math.ceil(limit * VISITOR_SHARE), "You have reached today's limit for model calls. Try again tomorrow.");
  await spend("everyone", limit, "Today's limit for model calls has been reached. Try again tomorrow.");
}

/** A new run or a note change makes earlier questions and drafts for that job out of date. */
async function closeOpenItems(rehearsalId: string, task: TaskKey, keepDrafts = false) {
  const sql = await db();
  for (const [table, open] of [["questions", "open"], ["edits", "pending"], ["access_requests", "pending"]] as const) {
    if (keepDrafts && table === "edits") continue;
    await sql.query(`update ${table} set status = 'superseded' where rehearsal_id = $1 and task = $2 and status = $3`, [rehearsalId, task, open]);
  }
}

/* -------------------------------------------------------- closing the gaps */

async function askLeaver(
  rehearsalId: string,
  task: TaskKey,
  period: PeriodKey,
  notes: NoteLine[],
  signal: Signal,
  submission: Submission | null,
) {
  const def = TASKS[task];
  const stuck = submission?.stuck ?? null;
  let body: string;
  let detail = "";
  try {
    body = (await team().question({
      task: def,
      notes: notes.filter((n) => n.task === task),
      signal,
      guesses: submission?.guesses ?? [],
      stuck,
    })).trim();
    if (!body || body.length > 600 || leaksSealedResult(body, task, period)) {
      body = fallbackQuestion(def, signal, null);
      detail = "Draft withheld by the leak check; a template was used";
    }
  } catch (error) {
    console.error("[lastfriday] question writer failed", error);
    body = fallbackQuestion(def, signal, null);
    detail = "Writer unavailable; a template was used";
  }
  const sql = await db();
  await sql.query(
    `insert into questions (id, rehearsal_id, task, period, kind, body) values ($1,$2,$3,$4,$5,$6)`,
    [newId("q"), rehearsalId, task, period, signal.kind, body],
  );
  await record(rehearsalId, { task, actor: "Question Writer", action: "ask", target: LEAVER, detail });
}

/** Last resort: keep the leaver's own words, all of them, split into note-sized lines. */
export function verbatimOps(answer: string): EditOp[] {
  const LONGEST = 390;
  const chunks: string[] = [];
  let rest = linkHandles(answer).trim();
  while (rest.length > LONGEST) {
    const window = rest.slice(0, LONGEST);
    const sentence = [...window.matchAll(/[.!?]\s/g)].at(-1)?.index;
    const space = window.lastIndexOf(" ");
    const cut = sentence !== undefined && sentence > 100 ? sentence + 1 : space > 100 ? space : LONGEST;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return [...chunks, rest].filter(Boolean).map((text) => ({ op: "add", text }));
}

export async function answerQuestion(rehearsalId: string, questionId: string, rawAnswer: string): Promise<void> {
  const answer = rawAnswer.trim();
  if (answer.length < 8) throw new UserError("Write a little more, so the note can be useful.", 400);
  if (answer.length > 800) throw new UserError("Keep the answer under 800 characters.", 400);
  const sql = await db();
  const [{ count }] = await sql.query<{ count: number }>(`select count(*)::int as count from edits where rehearsal_id = $1`, [rehearsalId]);
  if (count >= MAX_ANSWERS_PER_REHEARSAL) throw new UserError("This rehearsal has used all its answers. Start a new one.", 429);
  if (team().mode === "live") await spendDailyAllowance(rehearsalId);
  const [question] = await sql.query<{ task: TaskKey; body: string }>(
    `update questions q set status = 'answered', answer = $3, answered_at = clock_timestamp() where id = $2 and rehearsal_id = $1 and status = 'open'
       and not exists (select 1 from task_runs t where t.rehearsal_id = q.rehearsal_id and t.task = q.task and t.status = 'running' and t.lease_until > now())
     returning task, body`,
    [rehearsalId, questionId, answer],
  );
  if (!question) throw new UserError("This question is no longer open.");
  const { task } = question;
  await record(rehearsalId, { task, actor: LEAVER, action: "answer", target: TASKS[task].title });

  const { lines } = await latestNotes(rehearsalId);
  let ops: EditOp[] | null = null;
  let problem: string | null = null;
  for (let tries = 0; tries < 2 && !ops; tries++) {
    try {
      const draft = await team().scribe({ task, notes: lines, question: question.body, answer, previousProblem: problem });
      problem = rejectEdit(draft, { task, notes: lines, answer });
      if (!problem) ops = draft;
    } catch (error) {
      console.error("[lastfriday] scribe failed", error);
      break;
    }
  }
  const origin = ops ? "scribe" : "verbatim";
  await sql.query(
    `insert into edits (id, rehearsal_id, question_id, task, answer, ops, origin) values ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
    [newId("e"), rehearsalId, questionId, task, answer, JSON.stringify(ops ?? verbatimOps(answer)), origin],
  );
  await sql.query(
    `update task_runs set status = 'edit', error = null where rehearsal_id = $1 and task = $2 and status in ('question', 'error')`,
    [rehearsalId, task],
  );
  await record(rehearsalId, {
    task,
    actor: "Scribe",
    action: "propose note edit",
    target: TASKS[task].title,
    detail: ops ? "" : `Kept ${LEAVER}'s own words. ${problem ?? "The scribe was unavailable."}`,
  });
}

/** Returns the job to run again, or null when the edit was turned down. */
export async function decideEdit(rehearsalId: string, editId: string, approve: boolean, texts?: string[]): Promise<TaskKey | null> {
  const sql = await db();
  const [pending] = await sql.query<{ ops: EditOp[] }>(
    `select ops from edits where id = $2 and rehearsal_id = $1 and status = 'pending'`,
    [rehearsalId, editId],
  );
  if (!pending) throw new UserError("This edit has already been decided.");
  const ops = pending.ops.map((op, i) => ({ ...op, text: (texts?.[i] ?? op.text).trim() }));
  if (approve) ops.forEach((op) => validateLine(op.text));

  const [edit] = await sql.query<{ task: TaskKey; question_id: string }>(
    `update edits set status = $3, ops = $4::jsonb where id = $2 and rehearsal_id = $1 and status = 'pending' returning task, question_id`,
    [rehearsalId, editId, approve ? "approved" : "rejected", JSON.stringify(ops)],
  );
  if (!edit) throw new UserError("This edit has already been decided.");
  const { task } = edit;
  if (!approve) {
    await sql.query(`update questions set status = 'open' where id = $1`, [edit.question_id]);
    await setIdle(rehearsalId, task, "question");
    await record(rehearsalId, { task, actor: LEAVER, action: "reject edit", target: TASKS[task].title });
    return null;
  }
  await commitNotes(rehearsalId, `Answer about "${TASKS[task].title}"`, (current, version) =>
    applyOps(current.lines, ops, task, version, current.next_line),
  );
  await setIdle(rehearsalId, task, "ready");
  await record(rehearsalId, { task, actor: LEAVER, action: "approve edit", target: TASKS[task].title });
  return task;
}

function validateLine(text: string) {
  if (text.length < 3 || text.length > 400) throw new UserError("A note line needs between 3 and 400 characters.", 400);
  const unknown = mentionedHandles(text).find((h) => !DOCUMENTS.has(h));
  if (unknown) throw new UserError(`[${unknown}] is not one of the company's files.`, 400);
}

const setIdle = async (rehearsalId: string, task: TaskKey, status: TaskStatus) =>
  (await db()).query(
    `update task_runs set status = $3, error = null where rehearsal_id = $1 and task = $2 and status <> 'running'`,
    [rehearsalId, task, status],
  );

/** Change or remove one line by hand. Jobs that depend on it need a new rehearsal. */
export async function editLine(rehearsalId: string, lineId: string, text: string | null): Promise<void> {
  if (text !== null) validateLine(text.trim());
  const { lines } = await latestNotes(rehearsalId);
  const line = lines.find((n) => n.id === lineId);
  if (!line) throw new UserError("That line is no longer in the notes.", 404);
  if (text !== null && text.trim() === line.text) return;
  await commitNotes(rehearsalId, text === null ? `Removed ${lineId}` : `Changed ${lineId}`, (current, version) =>
    text === null
      ? current.lines.filter((n) => n.id !== lineId)
      : current.lines.map((n) => (n.id === lineId ? { ...n, text: text.trim(), since: version } : n)),
  );
  const sql = await db();
  for (const task of line.task ? [line.task] : TASK_KEYS) {
    // A drafted note holds an answer someone typed. Changing another line does not make it worthless.
    await closeOpenItems(rehearsalId, task, true);
    await sql.query(
      `update task_runs set status = 'ready', error = null
       where rehearsal_id = $1 and task = $2 and status not in ('running', 'untested')
         and not exists (select 1 from edits e where e.rehearsal_id = $1 and e.task = $2 and e.status = 'pending')`,
      [rehearsalId, task],
    );
  }
  await record(rehearsalId, { task: line.task, actor: LEAVER, action: "edit notes", target: lineId, detail: text === null ? "Removed" : "Changed" });
}

/* ----------------------------------------------------------------- access */

async function requestAccess(rehearsalId: string, task: TaskKey, denied: string[], notes: NoteLine[]) {
  const sql = await db();
  for (const document of denied) {
    const doc = DOCUMENTS.get(document)!;
    const noteText = notes.find((n) => mentionedHandles(n.text).includes(document))?.text ?? "";
    let reason = `The handover notes for "${TASKS[task].title}" say to open this file.`;
    let days = 7;
    try {
      const draft = await team().accessReason({ task: TASKS[task], documentTitle: doc.title, noteText });
      if (draft.reason.trim()) reason = draft.reason.trim().slice(0, 240);
      // The broker words the request. Code decides its limits.
      if (Number.isFinite(draft.days)) days = Math.min(14, Math.max(1, Math.round(draft.days)));
    } catch (error) {
      console.error("[lastfriday] access broker failed", error);
    }
    await sql.query(
      `insert into access_requests (id, rehearsal_id, task, document, reason, days) values ($1,$2,$3,$4,$5,$6)`,
      [newId("x"), rehearsalId, task, document, reason, days],
    );
    await record(rehearsalId, { task, actor: "Access Broker", action: "request access", target: document, detail: `Read only, ${days} days` });
  }
}

/** Returns the job to run again, or null when access was declined. */
export async function decideAccess(rehearsalId: string, requestId: string, grant: boolean): Promise<TaskKey | null> {
  const sql = await db();
  const [request] = await sql.query<{ task: TaskKey; document: string; days: number }>(
    `update access_requests
     set status = $3, expires_at = case when $4::boolean then now() + make_interval(days => days) end
     where id = $2 and rehearsal_id = $1 and status = 'pending' returning task, document, days`,
    [rehearsalId, requestId, grant ? "granted" : "declined", grant],
  );
  if (!request) throw new UserError("This request has already been decided.");
  const { task, document, days } = request;
  await record(rehearsalId, {
    task,
    actor: "Manager",
    action: grant ? "grant access" : "decline access",
    target: document,
    detail: grant ? `Read only, ${days} days` : "",
  });
  if (grant) {
    await setIdle(rehearsalId, task, "ready");
    return task;
  }
  await sql.query(
    `update task_runs set status = 'error', error = $3 where rehearsal_id = $1 and task = $2 and status <> 'running'`,
    [rehearsalId, task, "Access was declined, so the successor cannot do this job yet."],
  );
  return null;
}
