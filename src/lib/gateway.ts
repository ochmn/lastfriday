import "server-only";
import { calculate } from "./calc";
import { db } from "./db";
import type { DocRow, NoteLine, PeriodKey, Submission, TaskKey } from "./types";
import { LEAVER, SUCCESSOR } from "./world/company";
import { DOCUMENTS, mentionedHandles } from "./world/documents";

/** What each actor may do. Anything not listed is refused and logged. */
export const POLICY = {
  "Stand-in": ["open file", "calculate", "submit result"],
  Checker: ["compare with sealed result"],
  "Question Writer": ["ask"],
  Scribe: ["propose note edit"],
  "Access Broker": ["request access"],
  [LEAVER]: ["answer", "approve edit", "reject edit", "edit notes"],
  Manager: ["grant access", "decline access"],
} as const satisfies Record<string, readonly string[]>;
export type Actor = keyof typeof POLICY;

export async function record(
  rehearsalId: string,
  event: { task: TaskKey | null; attemptId?: string; actor: Actor; action: string; target: string; allowed?: boolean; detail?: string },
): Promise<void> {
  const permitted = (POLICY[event.actor] as readonly string[]).includes(event.action);
  const sql = await db();
  await sql.query(
    `insert into events (rehearsal_id, task, attempt_id, actor, action, target, allowed, detail)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [rehearsalId, event.task, event.attemptId ?? null, event.actor, event.action, event.target, permitted && (event.allowed ?? true), event.detail ?? ""],
  );
  if (!permitted) throw new Error(`${event.actor} may not ${event.action}`);
}

export async function activeGrants(rehearsalId: string): Promise<{ document: string; expires_at: Date }[]> {
  const sql = await db();
  return sql.query(
    `select document, max(expires_at) as expires_at from access_requests
     where rehearsal_id = $1 and status = 'granted' and expires_at > now() group by document`,
    [rehearsalId],
  );
}

type Opened = { ok: true; document: string; rows: DocRow[] };
type Refused = { ok: false; reason: string };

const MAX_CALLS = 24;
/** After this many refusals a flawed result is taken as it is, and the checker fails its unsupported rows. */
const MAX_RESUBMITS = 2;

/**
 * The only door between the stand-in and the company's files. One instance
 * serves one attempt; the month and the job are fixed by the server, so the
 * model cannot ask for another month, another job or the sealed result.
 */
export class StandInGateway {
  readonly openedRefs = new Set<string>();
  readonly deniedDocuments = new Set<string>();
  readonly citedForOpening = new Set<string>();
  submission: Submission | null = null;
  private calls = 0;
  private resubmits = 0;

  constructor(
    private readonly scope: { rehearsalId: string; attemptId: string; task: TaskKey; period: PeriodKey; notes: NoteLine[] },
  ) {}

  private log(action: string, target: string, allowed: boolean, detail: string) {
    const { rehearsalId, attemptId, task } = this.scope;
    return record(rehearsalId, { task, attemptId, actor: "Stand-in", action, target, allowed, detail });
  }

  private spend() {
    if (++this.calls > MAX_CALLS) throw new Error("The stand-in used too many tool calls");
  }

  async open(handle: string, noteLineId: string): Promise<Opened | Refused> {
    this.spend();
    const refuse = async (reason: string): Promise<Refused> => {
      await this.log("open file", handle.slice(0, 60), false, reason);
      return { ok: false, reason };
    };
    const doc = DOCUMENTS.get(handle);
    const line = this.scope.notes.find((n) => n.id === noteLineId);
    if (!line || !mentionedHandles(line.text).includes(handle)) {
      return refuse(`No note points here. ${noteLineId.slice(0, 8)} does not mention [${handle.slice(0, 40)}].`);
    }
    if (!doc) return refuse("There is no file with this name.");
    if (!doc.successorCanRead) {
      const granted = (await activeGrants(this.scope.rehearsalId)).some((g) => g.document === handle);
      if (!granted) {
        this.deniedDocuments.add(handle);
        return refuse(`${SUCCESSOR}'s account cannot open this file.`);
      }
    }
    const rows = doc.rows[this.scope.period];
    rows.forEach((r) => this.openedRefs.add(r.id));
    this.citedForOpening.add(line.id);
    await this.log("open file", handle, true, `Allowed by note ${line.id}`);
    return { ok: true, document: handle, rows };
  }

  async calculate(expressions: string[]): Promise<{ expression: string; result: number | string }[]> {
    this.spend();
    const results = expressions.slice(0, 60).map((expression) => {
      try {
        return { expression, result: calculate(expression) };
      } catch (error) {
        return { expression, result: `Error: ${(error as Error).message}` };
      }
    });
    await this.log("calculate", `${results.length} ${results.length === 1 ? "result" : "results"}`, true, "");
    return results;
  }

  /** What is wrong with the form of a result. Says nothing about whether it is right. */
  private slip(submission: Submission): string | null {
    const lines = new Set(this.scope.notes.map((n) => n.id));
    const seen = new Set<string>();
    for (const row of submission.rows) {
      const ref = row.ref.slice(0, 40);
      if (!this.openedRefs.has(row.ref)) return `"${ref}" is not a record id in any file you opened. Leave out rows that have no record.`;
      if (seen.has(row.ref)) return `"${ref}" appears twice.`;
      seen.add(row.ref);
      const bad = row.noteLines.find((id) => !lines.has(id));
      if (bad !== undefined) return `"${bad.slice(0, 40)}" is not a note line. Give each id on its own, such as "${this.scope.notes[0].id}".`;
      if (row.noteLines.length === 0) return `"${ref}" cites no note line.`;
    }
    return null;
  }

  async submit(submission: Submission): Promise<{ accepted: true } | { accepted: false; reason: string }> {
    this.spend();
    const reason = this.slip(submission);
    if (reason && this.resubmits < MAX_RESUBMITS) {
      this.resubmits++;
      await this.log("submit result", `${submission.rows.length} rows`, false, reason);
      return { accepted: false, reason: `${reason} Correct this and submit again.` };
    }
    this.submission = submission;
    await this.log("submit result", `${submission.rows.length} rows`, true, submission.stuck ? "Reported being stuck" : "");
    return { accepted: true };
  }
}
