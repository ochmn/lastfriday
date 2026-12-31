import "server-only";
import { team } from "./agents";
import { db } from "./db";
import { draftingTasks, latestNotes, relevant } from "./engine";
import { date, provenGuesses } from "./format";
import {
  TASK_KEYS,
  type AttemptView,
  type Comparison,
  type EditOp,
  type LineCoverage,
  type NoteLine,
  type PeriodKey,
  type RehearsalView,
  type Signal,
  type SignalKind,
  type Submission,
  type TaskKey,
  type TaskStatus,
} from "./types";
import { INITIAL_NOTES, LEAVER, SAMPLE_ANSWERS, SUCCESSOR, TASKS } from "./world/company";
import { DOCUMENTS, findRow, linkHandles, mentionedHandles, rowLabel } from "./world/documents";

const COVERAGE: Record<TaskStatus, LineCoverage> = {
  proven: "proven",
  question: "gap",
  edit: "gap",
  access: "gap",
  error: "untested",
  untested: "untested",
  running: "untested",
  ready: "untested",
};

type AttemptRow = {
  id: string; task: TaskKey; period: PeriodKey; note_version: number; signal: Signal;
  comparison: Comparison | null; submission: (Submission & { opened: string[] }) | null; tokens: number; ms: number;
};

const fileTitle = (handle: string) => DOCUMENTS.get(handle)?.title ?? handle;

/** Ready-made replies that can still help: a deleted original line first, then sample answers not in the notes yet. */
function samplesFor(task: TaskKey, kind: SignalKind, notes: NoteLine[]) {
  const deleted = INITIAL_NOTES.filter((first) => first.task === task && !notes.some((n) => n.id === first.id || n.text.includes(first.text)));
  const present = new Set(notes.map((n) => n.text));
  return [
    ...(deleted.length ? [{ label: deleted.length > 1 ? "The deleted lines" : "The deleted line", text: deleted.map((n) => n.text).join(" ") }] : []),
    ...(kind === "stuck" ? [] : (SAMPLE_ANSWERS[task] ?? []).filter((s) => !present.has(linkHandles(s.text)))),
  ];
}

export async function rehearsalView(id: string): Promise<RehearsalView> {
  const notes = await latestNotes(id);
  const sql = await db();
  const [runs, attempts, questions, edits, access, grants, events, [{ total }], drafting] = await Promise.all([
    sql.query<{ task: TaskKey; status: TaskStatus; error: string | null; expired: boolean }>(
      `select task, status, error, coalesce(lease_until < now(), false) as expired from task_runs where rehearsal_id = $1`, [id]),
    sql.query<AttemptRow>(`select * from attempts where rehearsal_id = $1 order by created_at`, [id]),
    sql.query<{ id: string; task: TaskKey; body: string; kind: SignalKind; period: PeriodKey; answer: string | null }>(
      `select id, task, body, kind, period, answer from questions where rehearsal_id = $1 and status = 'open' order by created_at`, [id]),
    sql.query<{ id: string; task: TaskKey; answer: string; ops: EditOp[]; origin: "scribe" | "verbatim" }>(
      `select id, task, answer, ops, origin from edits where rehearsal_id = $1 and status = 'pending' order by created_at`, [id]),
    sql.query<{ id: string; task: TaskKey; document: string; reason: string; days: number }>(
      `select id, task, document, reason, days from access_requests where rehearsal_id = $1 and status = 'pending' order by created_at`, [id]),
    sql.query<{ document: string; expires_at: Date; expired: boolean }>(
      `select document, max(expires_at) as expires_at, max(expires_at) < now() as expired from access_requests
       where rehearsal_id = $1 and status = 'granted' group by document`, [id]),
    sql.query<{ id: number; task: TaskKey | null; actor: string; action: string; target: string; allowed: boolean; detail: string; at: Date }>(
      `select id, task, actor, action, target, allowed, detail, at from events where rehearsal_id = $1 order by id desc limit 200`, [id]),
    sql.query<{ total: number }>(`select count(*)::int as total from events where rehearsal_id = $1`, [id]),
    draftingTasks(id),
  ]);

  const status = new Map<TaskKey, { status: TaskStatus; error: string | null }>();
  for (const r of runs) {
    const interrupted = r.status === "running" && r.expired;
    status.set(r.task, interrupted ? { status: "error", error: "The run was interrupted. Run it again." } : r);
  }
  /** While a job runs, its earlier questions and drafts are about to be replaced. */
  const settled = <T extends { task: TaskKey }>(items: T[]) => items.filter((i) => status.get(i.task)?.status !== "running");
  const lastTested = new Map(attempts.map((a) => [a.task, a.note_version]));
  const versions = await sql.query<{ version: number; lines: NoteLine[] }>(
    `select version, lines from notes where rehearsal_id = $1 and version = any($2::int[])`, [id, [...new Set(lastTested.values())]]);
  const outdated = (key: TaskKey) => {
    const tested = versions.find((v) => v.version === lastTested.get(key));
    return Boolean(tested) && relevant(tested!.lines, key) !== relevant(notes.lines, key);
  };
  const allProven = TASK_KEYS.every((k) => status.get(k)?.status === "proven");
  const agents = team();

  const toAttempt = (a: AttemptRow): AttemptView => ({
    id: a.id,
    period: a.period,
    noteVersion: a.note_version,
    signal: a.signal,
    comparison: a.comparison,
    guesses: a.submission?.guesses ?? [],
    rows: (a.submission?.rows ?? []).map((r) => {
      // A name is shown only if this attempt really opened the file it comes from.
      const found = a.submission!.opened.includes(r.ref) ? findRow(a.period, r.ref) : null;
      return { ...r, label: found ? rowLabel(found.row) : r.ref };
    }),
    tokens: a.tokens,
    ms: a.ms,
  });

  return {
    id,
    mode: agents.mode,
    model: agents.model,
    noteVersion: notes.version,
    notes: notes.lines.map((n) => ({
      ...n,
      coverage: n.task ? COVERAGE[status.get(n.task)?.status ?? "untested"] : allProven ? "proven" : "untested",
    })),
    tasks: TASK_KEYS.map((key) => {
      const mine = attempts.filter((a) => a.task === key);
      const { title, unit, verb } = TASKS[key];
      return {
        key, title, unit, verb,
        status: status.get(key)?.status ?? "untested",
        error: status.get(key)?.error ?? null,
        attempts: mine.slice(-6).map(toAttempt),
        attemptCount: mine.length,
        outdated: outdated(key),
        drafting: drafting.includes(key),
        temporaryAccess: grants
          .filter((g) => notes.lines.some((n) => n.task === key && mentionedHandles(n.text).includes(g.document)))
          .map((g) => ({ documentTitle: fileTitle(g.document), expiresAt: new Date(g.expires_at).toISOString(), expired: g.expired })),
      };
    }),
    questions: settled(questions).map(({ body, answer, ...q }) => ({ ...q, text: body, previousAnswer: answer, samples: samplesFor(q.task, q.kind, notes.lines) })),
    edits: settled(edits),
    access: settled(access).map((a) => ({ ...a, documentTitle: fileTitle(a.document) })),
    eventCount: total,
    events: events.map((e) => ({ ...e, at: new Date(e.at).toISOString() })),
  };
}

/** The finished handover as a Markdown file, with the evidence for each job. */
export async function exportMarkdown(id: string): Promise<string> {
  const view = await rehearsalView(id);
  const proven = view.tasks.filter((t) => t.status === "proven").length;
  const out = [
    "# Handover notes",
    "",
    `Version ${view.noteVersion}. ${proven} of ${view.tasks.length} jobs proven by rehearsal. Synthetic company data.`,
    `Stand-in: ${view.model}${view.mode === "simulated" ? " (simulated, no language model)" : ""}.`,
    "",
    ...view.notes.filter((n) => !n.task).map((n) => n.text),
  ];
  for (const task of view.tasks) {
    out.push("", `## ${task.title}`, "", ...view.notes.filter((n) => n.task === task.key).map((n) => `- ${n.text}`));
    out.push("", task.status === "proven"
      ? `Proven on two different months after ${task.attemptCount} attempts.`
      : `Not proven yet (${task.status}).`);
    const guesses = task.status === "proven" ? provenGuesses(task) : [];
    if (guesses.length) out.push("", `The stand-in had to guess, so check these with ${LEAVER}:`, "", ...guesses.map((g) => `- ${g}`));
    for (const a of task.temporaryAccess) {
      out.push("", `${SUCCESSOR}'s access to "${a.documentTitle}" ${a.expired ? "ended" : "ends"} on ${date(a.expiresAt)}. Arrange lasting access before the next month-end.`);
    }
  }
  return out.join("\n") + "\n";
}
