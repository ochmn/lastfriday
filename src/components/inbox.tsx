"use client";
import { useEffect, useRef, useState } from "react";
import type { AccessView, EditView, QuestionView, RehearsalView, TaskKey } from "@/lib/types";
import { NoteText } from "./notes";
import type { Act } from "./rehearsal";

export function Inbox({ view, act, busy, untouched, running }: { view: RehearsalView; act: Act; busy: ReadonlySet<string>; untouched: boolean; running: boolean }) {
  const title = (key: string) => view.tasks.find((t) => t.key === key)!.title;
  const count = view.questions.length + view.edits.length + view.access.length;
  const allProven = view.tasks.every((t) => t.status === "proven");
  const drafting = view.tasks.filter((t) => t.drafting);
  // A finished card disappears with the button that had keyboard focus. Put focus somewhere useful.
  const heading = useRef<HTMLHeadingElement>(null);
  const cards = [...view.edits, ...view.questions, ...view.access].map((c) => c.id).join(" ");
  const before = useRef(cards);
  useEffect(() => {
    const gone = before.current.split(" ").some((id) => id && !cards.includes(id));
    if (gone && document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
    before.current = cards;
  }, [cards]);
  // Kept here, by job, so that unsent text survives a rerun that replaces the card.
  const [typed, setTyped] = useState<Partial<Record<TaskKey, string>>>({});
  return (
    <section aria-labelledby="inbox-title" className="rounded-lg border border-rule bg-paper">
      <div className="flex items-baseline justify-between border-b border-rule px-5 py-3.5">
        <h2 id="inbox-title" ref={heading} tabIndex={-1} className="font-bold outline-none">Waiting for a person</h2>
        <span className="num text-sm text-soft">{count}</span>
      </div>
      {count === 0 && drafting.length === 0 && (
        <p className="px-5 py-6 text-sm leading-relaxed text-soft">
          {untouched
            ? "Questions for Megan will appear here once the stand-in has tried her jobs."
            : running
              ? "The stand-in is working."
              : allProven
                ? "Nothing left to ask. Try deleting a line from the notes and running that job again."
                : "Nothing to answer right now. Run the jobs that are not proven yet."}
        </p>
      )}
      {drafting.map((t) => <p key={t.key} className="border-b border-rule px-5 py-4 text-sm text-soft">Writing the note about &ldquo;{t.title}&rdquo;…</p>)}
      <ul>
        {view.edits.map((e) => <EditCard key={e.id} edit={e} title={title(e.task)} view={view} act={act} busy={busy.has(e.id)} />)}
        {view.questions.map((q) => <QuestionCard key={q.id} question={q} title={title(q.task)} act={act} busy={busy.has(q.id)} simulated={view.mode === "simulated"} answer={typed[q.task] ?? q.previousAnswer ?? ""} setAnswer={(text) => setTyped((t) => ({ ...t, [q.task]: text }))} />)}
        {view.access.map((a) => <AccessCard key={a.id} request={a} title={title(a.task)} act={act} busy={busy.has(a.id)} />)}
      </ul>
    </section>
  );
}

function Card({ who, title, children }: { who: string; title: string; children: React.ReactNode }) {
  return (
    <li className="border-b border-rule px-5 py-4 last:border-0">
      <p className="text-sm text-soft"><span className="font-semibold text-ink">{who}</span>, about &ldquo;{title}&rdquo;</p>
      {children}
    </li>
  );
}

function QuestionCard({ question, title, act, busy, simulated, answer, setAnswer }: { question: QuestionView; title: string; act: Act; busy: boolean; simulated: boolean; answer: string; setAnswer: (text: string | undefined) => void }) {
  return (
    <Card who="For Megan" title={title}>
      <p className="mt-2 leading-relaxed font-medium">{question.text}</p>
      <form
        className="mt-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act({ type: "answer", questionId: question.id, answer }, question.id)) setAnswer(undefined);
        }}
      >
        <label htmlFor={`a-${question.id}`} className="sr-only">Megan&rsquo;s answer</label>
        <textarea
          id={`a-${question.id}`}
          rows={3}
          maxLength={800}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Answer as Megan"
          className="w-full rounded-md border border-soft bg-paper p-2.5 text-[0.95rem] leading-relaxed placeholder:text-soft"
        />
        {question.samples.length > 0 && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-soft">
            Fill in:
            {question.samples.map((s) => (
              <button key={s.label} type="button" className="min-h-8 font-medium text-cobalt hover:underline" onClick={() => setAnswer(s.text)}>
                {s.label}
              </button>
            ))}
          </p>
        )}
        {simulated && <p className="mt-1.5 text-sm text-soft">The simulator understands only a few phrasings.{question.samples.some((s) => s.label === "Megan's full answer") && " Megan\u2019s full answer always works."}</p>}
        <button className="btn-main mt-2" disabled={busy || answer.trim().length < 8}>{busy ? "Writing the note…" : "Send answer"}</button>
      </form>
    </Card>
  );
}

function EditCard({ edit, title, view, act, busy }: { edit: EditView; title: string; view: RehearsalView; act: Act; busy: boolean }) {
  const [texts, setTexts] = useState<string[] | null>(null);
  const decide = (approve: boolean) => act({ type: "edit", editId: edit.id, approve, ...(approve && texts ? { texts } : {}) }, edit.id);
  return (
    <Card who="For Megan to approve" title={title}>
      <div className="mt-2 grid gap-2">
        {edit.ops.map((op, i) => {
          const before = op.op === "replace" ? view.notes.find((n) => n.id === op.lineId) : null;
          return (
            <div key={i} className="overflow-hidden rounded-md border border-rule text-[0.95rem] leading-relaxed">
              {before && <p className="bg-gap-wash px-3 py-2 text-gap line-through"><span className="sr-only">Removes: </span>{before.text}</p>}
              {texts ? (
                <textarea
                  aria-label={`New note ${i + 1}`}
                  autoFocus={i === 0}
                  rows={3}
                  maxLength={400}
                  value={texts[i]}
                  onChange={(e) => setTexts(texts.map((t, j) => (j === i ? e.target.value : t)))}
                  className="block w-full p-3"
                />
              ) : (
                <p className="bg-proven-wash px-3 py-2"><span className="sr-only">Adds: </span><NoteText text={op.text} /></p>
              )}
            </div>
          );
        })}
      </div>
      {edit.origin === "verbatim" && view.mode === "live" && (
        <p className="mt-2 text-sm text-soft">These are Megan&rsquo;s own words. The drafted note did not pass the checks.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-main" disabled={busy} onClick={() => decide(true)}>{busy ? "Saving…" : "Approve and test again"}</button>
        {!texts && <button className="btn-plain" disabled={busy} onClick={() => setTexts(edit.ops.map((o) => o.text))}>Edit</button>}
        <button className="btn-plain" disabled={busy} onClick={() => decide(false)}>Reject</button>
      </div>
    </Card>
  );
}

function AccessCard({ request, title, act, busy }: { request: AccessView; title: string; act: Act; busy: boolean }) {
  const decide = (grant: boolean) => act({ type: "access", requestId: request.id, grant }, request.id);
  return (
    <Card who="For the manager" title={title}>
      <p className="mt-2 leading-relaxed font-medium">{request.reason}</p>
      <p className="mt-1.5 text-sm text-soft">{request.documentTitle}. Read only, for {request.days} {request.days === 1 ? "day" : "days"}, then it ends by itself.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-main" disabled={busy} onClick={() => decide(true)}>{busy ? "Saving…" : "Grant and test again"}</button>
        <button className="btn-plain" disabled={busy} onClick={() => decide(false)}>Decline</button>
      </div>
    </Card>
  );
}
