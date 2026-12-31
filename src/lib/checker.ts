import "server-only";
import type { Comparison, NoteLine, PeriodKey, Signal, SignalKind, Submission, TaskKey } from "./types";
import { roundTo } from "./calc";
import { findRow, rowLabel } from "./world/documents";
import { sealedResult } from "./world/sealed";

/** One cent of room for rounding. A whole unit or dollar off is a mismatch. */
const TOLERANCE = 0.011;

/**
 * Plain code, no model. Compares an attempt with what the leaver really did
 * and lets out two things: a Signal that agents may read, and a Comparison
 * (totals) that only the leaver's and manager's screen receives.
 */
export function check(input: {
  task: TaskKey;
  period: PeriodKey;
  submission: Submission | null;
  notes: NoteLine[];
  /** Record ids that really came back through the gateway in this attempt. */
  openedRefs: ReadonlySet<string>;
  /** True if the gateway refused a file the notes point to. */
  accessDenied: boolean;
}): { signal: Signal; comparison: Comparison | null } {
  const real = sealedResult(input.task, input.period);
  const rows = input.submission?.rows ?? [];
  const usableLines = new Set(
    input.notes.filter((n) => n.task === null || n.task === input.task).map((n) => n.id),
  );

  const seen = new Set<string>();
  let unsupported = 0;
  let extra = 0;
  let wrong = 0;
  for (const row of rows) {
    const cited = row.noteLines.length > 0 && row.noteLines.every((id) => usableLines.has(id));
    if (!cited || !input.openedRefs.has(row.ref) || seen.has(row.ref)) {
      unsupported++;
      continue;
    }
    seen.add(row.ref);
    const expected = real.get(row.ref);
    if (expected === undefined) extra++;
    else if (Math.abs(expected - row.value) > TOLERANCE) wrong++;
  }
  const missing = [...real.keys()].filter((ref) => !seen.has(ref)).length;

  let kind: SignalKind;
  let affected = 0;
  if (!unsupported && !extra && !wrong && !missing) kind = "matched";
  else if (input.accessDenied) kind = "blocked";
  else if (!input.submission || input.submission.stuck || rows.length === 0) kind = "stuck";
  else if (unsupported) [kind, affected] = ["unsupported", unsupported];
  else if (missing && extra) [kind, affected] = ["mixed_rows", missing + extra];
  else if (missing) [kind, affected] = ["missing_rows", missing];
  else if (extra) [kind, affected] = ["extra_rows", extra];
  else [kind, affected] = ["wrong_values", wrong];

  const total = (values: Iterable<number>) => roundTo([...values].reduce((a, b) => a + b, 0), 2);
  return {
    signal: {
      kind,
      period: input.period,
      ourCount: rows.length,
      realCount: real.size,
      affected,
    },
    comparison: rows.length
      ? {
          ourCount: rows.length,
          ourTotal: total(rows.map((r) => r.value)),
          realCount: real.size,
          realTotal: total(real.values()),
        }
      : null,
  };
}

/**
 * Second lock on the seal: refuse any outgoing question that names a record,
 * or quotes an amount, from the sealed result.
 */
export function leaksSealedResult(text: string, task: TaskKey, period: PeriodKey): boolean {
  const haystack = text.toLowerCase();
  const digits = new Set((text.match(/\d[\d,.]*/g) ?? []).map((n) => Number(n.replace(/[,.]+$/, "").replace(/,/g, ""))));
  const real = sealedResult(task, period);
  let sum = 0;
  for (const [ref, value] of real) {
    sum += value;
    const found = findRow(period, ref);
    if (haystack.includes(ref.toLowerCase())) return true;
    if (found && haystack.includes(rowLabel(found.row).toLowerCase())) return true;
    if (value >= 100 && digits.has(value)) return true;
  }
  return digits.has(roundTo(sum, 2));
}
