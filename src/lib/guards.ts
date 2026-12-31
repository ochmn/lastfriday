import type { EditOp, NoteLine, TaskKey } from "./types";
import { DOCUMENTS, mentionedHandles } from "./world/documents";

const numbersIn = (text: string) =>
  new Set((text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => String(Number(n.replace(/,/g, "")))));

/**
 * Checks a proposed note edit before the leaver sees it. The scribe may only
 * restate what the leaver said: no new numbers, no unknown files, no edits to
 * another job's notes. Returns a reason, or null when the edit is acceptable.
 */
export function rejectEdit(ops: EditOp[], ctx: { task: TaskKey; notes: NoteLine[]; answer: string }): string | null {
  if (ops.length === 0) return "The edit is empty.";
  if (ops.length > 3) return "An edit may change at most three lines.";
  const own = ctx.notes.filter((n) => n.task === ctx.task);
  const known = numbersIn([ctx.answer, ...own.map((n) => n.text)].join(" \n "));
  const touched = new Set<string>();
  for (const op of ops) {
    const text = op.text.trim();
    if (text.length < 8) return "A note line is too short to be useful.";
    if (text.length > 320) return "A note line is longer than 320 characters.";
    if (op.op === "replace") {
      if (!own.some((n) => n.id === op.lineId)) return `Line ${op.lineId} is not part of this job's notes.`;
      if (own.some((n) => n.id === op.lineId && n.text === text)) return `Line ${op.lineId} is unchanged. Change it or leave it out.`;
      if (touched.has(op.lineId)) return `Line ${op.lineId} is changed twice.`;
      touched.add(op.lineId);
    }
    for (const n of numbersIn(text)) {
      if (!known.has(n)) return `The number ${n} was not in the answer or the existing notes.`;
    }
    for (const handle of mentionedHandles(text)) {
      if (!DOCUMENTS.has(handle)) return `[${handle}] is not a known file.`;
    }
  }
  return null;
}

/** Applies approved operations and stamps the changed lines with the new version. */
export function applyOps(notes: NoteLine[], ops: EditOp[], task: TaskKey, version: number, nextId: number): NoteLine[] {
  const out = notes.map((n) => ({ ...n }));
  for (const op of ops) {
    const target = op.op === "replace" && out.find((n) => n.id === op.lineId && n.task === task);
    if (target) {
      Object.assign(target, { text: op.text.trim(), since: version });
      continue;
    }
    // New text, or its line was deleted in the meantime. Approved words are never dropped.
    const added: NoteLine = { id: `L${nextId++}`, task, text: op.text.trim(), since: version };
    const lastOfTask = out.findLastIndex((n) => n.task === task);
    out.splice(lastOfTask === -1 ? out.length : lastOfTask + 1, 0, added);
  }
  return out;
}
