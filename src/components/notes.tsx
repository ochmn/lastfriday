"use client";
import { useState } from "react";
import type { RehearsalView, TaskKey } from "@/lib/types";
import type { Act } from "./rehearsal";

const BAR = { proven: "bg-proven", gap: "bg-gap", untested: "bg-rule" } as const;
const MEANING = { proven: "Proven", gap: "Has a gap", untested: "Not tested" } as const;

/** Shows [file-name] mentions as file tags. */
export function NoteText({ text }: { text: string }) {
  return text.split(/(\[[a-z0-9-]+\])/g).map((part, i) =>
    /^\[.+\]$/.test(part) ? (
      <span key={i} className="rounded-[3px] bg-cobalt-wash px-1 py-px font-mono text-[0.82em] text-cobalt-deep">{part.slice(1, -1)}</span>
    ) : (
      part
    ),
  );
}

type Line = RehearsalView["notes"][number];

export function Notes({ view, focus, act, busy }: { view: RehearsalView; focus: TaskKey | null; act: Act; busy: ReadonlySet<string> }) {
  const groups = [
    { key: null, title: null, lines: view.notes.filter((n) => n.task === null) },
    ...view.tasks.map((t) => ({ key: t.key, title: t.title, lines: view.notes.filter((n) => n.task === t.key) })),
  ];
  return (
    <section aria-labelledby="notes-title" className="overflow-hidden rounded-lg border border-rule bg-paper">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-rule px-5 py-3.5">
        <h2 id="notes-title" className="font-bold">Handover notes</h2>
        <p className="text-sm text-soft">Version {view.noteVersion}. Edit any line to test it.</p>
      </div>
      {groups.map((group) => (
        <div key={group.key ?? "general"} className={`border-b border-rule pb-2 transition-opacity last:border-0 ${focus && group.key && focus !== group.key ? "opacity-40" : ""}`}>
          {group.title && <h3 className="px-5 pt-3.5 pb-1 text-sm font-bold">{group.title}</h3>}
          <ul className={group.title ? "" : "pt-2"}>
            {group.lines.map((line) => (
              <LineRow key={line.id} line={line} fresh={line.since > 1} act={act} busy={busy.has(`line-${line.id}`)} />
            ))}
            {group.key && group.lines.length === 0 && <li className="px-5 py-2 text-sm text-gap">No notes left for this job.</li>}
          </ul>
        </div>
      ))}
    </section>
  );
}

function LineRow({ line, fresh, act, busy }: { line: Line; fresh: boolean; act: Act; busy: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = async (text: string | null) => {
    if (await act({ type: "line", lineId: line.id, text }, `line-${line.id}`)) setDraft(null);
  };
  return (
    <li className={`group grid grid-cols-[4px_2.75rem_1fr_auto] ${busy ? "opacity-50" : ""}`}>
      <span className={BAR[line.coverage]} title={MEANING[line.coverage]} />
      <span className="pt-2.5 text-center font-mono text-xs text-soft">{line.id}</span>
      {draft === null ? (
        <>
          <p className="py-1.5 pr-2 text-[0.95rem] leading-relaxed">
            <span className="sr-only">{MEANING[line.coverage]}. </span>
            <NoteText text={line.text} />
            {fresh && <span className="ml-2 text-xs font-semibold whitespace-nowrap text-cobalt">Changed in v{line.since}</span>}
          </p>
          <button
            className="mr-2 min-h-9 self-start rounded px-2 text-sm font-medium text-cobalt hover:bg-cobalt-wash"
            onClick={() => setDraft(line.text)}
            aria-label={`Edit line ${line.id}`}
          >
            Edit
          </button>
        </>
      ) : (
        <form className="col-span-2 py-2 pr-4" onSubmit={(e) => { e.preventDefault(); save(draft); }}>
          <label className="sr-only" htmlFor={`edit-${line.id}`}>Text of line {line.id}</label>
          <textarea
            id={`edit-${line.id}`}
            autoFocus
            rows={3}
            maxLength={400}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full rounded-md border border-soft bg-paper p-2.5 text-[0.95rem] leading-relaxed"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="btn-main" disabled={busy}>Save line</button>
            <button type="button" className="btn-plain" disabled={busy} onClick={() => save(null)}>Delete line</button>
            <button type="button" className="btn-plain" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}
