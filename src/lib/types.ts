/** Shared shapes. Safe to import from both server and client code. */

export const TASK_KEYS = [
  "supplier-payments",
  "overdue-reminders",
  "courier-pay",
  "stock-reorder",
  "euro-sales",
  "sales-commission",
] as const;
export type TaskKey = (typeof TASK_KEYS)[number];

export type PeriodKey = "2026-11" | "2026-10";

export type DocRow = { id: string } & Record<string, string | number>;

export type NoteLine = {
  /** Stable id such as "L7". Never reused, so a citation keeps its meaning. */
  id: string;
  /** null = applies to every task */
  task: TaskKey | null;
  text: string;
  /** Version in which this line was last written. */
  since: number;
};

/** One line of work: which record, what number, and which note told you so. */
export type ResultRow = { ref: string; value: number; noteLines: string[] };

export type Submission = {
  rows: ResultRow[];
  guesses: string[];
  stuck: string | null;
};

export type SignalKind =
  | "matched"
  | "missing_rows"
  | "extra_rows"
  | "mixed_rows"
  | "wrong_values"
  | "unsupported"
  | "blocked"
  | "stuck";

/**
 * What agents may learn about a failed check. It carries a kind and counts,
 * never a record id, a name or an amount from the sealed result.
 */
export type Signal = {
  kind: SignalKind;
  period: PeriodKey;
  ourCount: number;
  realCount: number;
  /** How many of our rows disagree with the sealed result. */
  affected: number;
};

/** Totals shown to the leaver and the manager. Never handed to an agent. */
export type Comparison = {
  ourCount: number;
  ourTotal: number;
  realCount: number;
  realTotal: number;
};

export type TaskStatus =
  | "untested"
  | "running"
  | "proven"
  | "question"
  | "edit"
  | "access"
  | "ready"
  | "error";

export type EditOp =
  | { op: "add"; text: string }
  | { op: "replace"; lineId: string; text: string };

export type AttemptView = {
  id: string;
  period: PeriodKey;
  noteVersion: number;
  signal: Signal;
  comparison: Comparison | null;
  guesses: string[];
  rows: { ref: string; label: string; value: number; noteLines: string[] }[];
  tokens: number;
  ms: number;
};

export type TaskView = {
  key: TaskKey;
  title: string;
  unit: "USD" | "units";
  verb: string;
  status: TaskStatus;
  error: string | null;
  attempts: AttemptView[];
  attemptCount: number;
  /** The notes for this job changed after its last attempt, so that result is history. */
  outdated: boolean;
  /** An answer was sent and its note edit is still being written. */
  drafting: boolean;
  /** Files this job needs that only a temporary grant opens for the successor. */
  temporaryAccess: { documentTitle: string; expiresAt: string; expired: boolean }[];
};

export type QuestionView = {
  id: string;
  task: TaskKey;
  text: string;
  kind: SignalKind;
  period: PeriodKey;
  /** Set when a drafted note was rejected, so the text need not be typed again. */
  previousAnswer: string | null;
  samples: { label: string; text: string }[];
};

export type EditView = {
  id: string;
  task: TaskKey;
  answer: string;
  ops: EditOp[];
  origin: "scribe" | "verbatim";
};

export type AccessView = {
  id: string;
  task: TaskKey;
  document: string;
  documentTitle: string;
  reason: string;
  days: number;
};

export type EventView = {
  id: number;
  task: TaskKey | null;
  actor: string;
  action: string;
  target: string;
  allowed: boolean;
  detail: string;
  at: string;
};

export type LineCoverage = "proven" | "gap" | "untested";

export type RehearsalView = {
  id: string;
  mode: "live" | "simulated";
  model: string;
  noteVersion: number;
  notes: (NoteLine & { coverage: LineCoverage })[];
  tasks: TaskView[];
  questions: QuestionView[];
  edits: EditView[];
  access: AccessView[];
  events: EventView[];
  eventCount: number;
};
