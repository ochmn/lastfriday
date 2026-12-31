"use client";
import { useState } from "react";
import { amount, count, date, latestRound, month, provenGuesses } from "@/lib/format";
import type { AttemptView, RehearsalView, TaskKey, TaskStatus, TaskView } from "@/lib/types";
import type { Act } from "./rehearsal";

const STATUS: Record<TaskStatus, { label: string; tone: string }> = {
  untested: { label: "Not tested", tone: "text-soft" },
  running: { label: "Rehearsing", tone: "text-cobalt" },
  proven: { label: "Proven", tone: "text-proven" },
  question: { label: "Gap found", tone: "text-gap" },
  edit: { label: "Note to approve", tone: "text-wait" },
  access: { label: "Access needed", tone: "text-wait" },
  ready: { label: "Ready to test again", tone: "text-cobalt" },
  error: { label: "Stopped", tone: "text-gap" },
};

const MONTHS = ["2026-11", "2026-10"] as const;

type Props = { view: RehearsalView; focus: TaskKey | null; setFocus: (t: TaskKey | null) => void; act: Act; busy: ReadonlySet<string> };

export function Jobs({ view, focus, setFocus, act, busy }: Props) {
  return (
    <section aria-labelledby="jobs-title" className="overflow-hidden rounded-lg border border-rule bg-paper">
      <div className="border-b border-rule px-5 py-3.5">
        <h2 id="jobs-title" className="font-bold">Rehearsal</h2>
        <p className="mt-0.5 text-sm text-soft">Each job must match in two months, so a note that fits only one month fails.</p>
      </div>
      <ul>
        {view.tasks.map((task) => (
          <Job key={task.key} task={task} open={focus === task.key} toggle={() => setFocus(focus === task.key ? null : task.key)} act={act} busy={busy.has(`run-${task.key}`)} />
        ))}
      </ul>
    </section>
  );
}

function Job({ task, open, toggle, act, busy }: { task: TaskView; open: boolean; toggle: () => void; act: Act; busy: boolean }) {
  const status = STATUS[task.status];
  const last = task.attempts.at(-1);
  const running = task.status === "running";
  return (
    <li className="border-b border-rule last:border-0">
      <div className={`h-1 ${running ? "working bg-cobalt-wash" : ""}`} />
      <div className="px-5 pt-2 pb-4">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="font-semibold">{task.title}</h3>
          <span className={`text-sm font-semibold whitespace-nowrap ${status.tone}`}>{status.label}</span>
        </div>
        {last && !running && <Outcome attempt={last} task={task} />}
        {task.status === "proven" && <Caveats task={task} />}
        {task.error && <p className="mt-2 text-sm text-gap">{task.error}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <Months task={task} />
          <span className="ml-auto flex gap-4">
            {last && (
              <button className="min-h-8 font-medium text-cobalt hover:underline" onClick={toggle} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} work: ${task.title}`}>
                {open ? "Hide work" : "Show work"}
              </button>
            )}
            <button
              className="min-h-8 font-medium text-cobalt hover:underline disabled:cursor-not-allowed disabled:text-soft disabled:no-underline"
              disabled={running || busy || task.drafting || task.status === "edit"}
              onClick={() => act({ type: "run", task: task.key }, `run-${task.key}`)}
              aria-label={`${last ? "Run again" : "Run"}: ${task.title}`}
            >
              {last ? "Run again" : "Run"}
            </button>
          </span>
        </div>
        {open && last && <Work attempt={last} task={task} />}
      </div>
    </li>
  );
}

/** One mark per month, based on the newest notes that month was tested with. */
function Months({ task }: { task: TaskView }) {
  const round = latestRound(task);
  const stale = task.outdated || task.status === "ready" || task.status === "running" || task.status === "untested";
  return (
    <span className="flex gap-4">
      {MONTHS.map((key) => {
        const attempt = stale ? undefined : round.find((a) => a.period === key);
        const kind = attempt?.signal.kind;
        const tone = !kind ? "border-soft" : kind === "matched" ? "border-proven bg-proven" : kind === "blocked" ? "border-wait bg-wait" : "border-gap bg-gap";
        return (
          <span key={key} className="flex items-center gap-1.5 text-soft">
            <span aria-hidden className={`h-2.5 w-2.5 rounded-full border ${tone}`} />
            {month(key)}
            <span className="sr-only">{!kind ? "not tested" : kind === "matched" ? "matched" : kind === "blocked" ? "blocked, access needed" : "did not match"}</span>
          </span>
        );
      })}
    </span>
  );
}

function Outcome({ attempt, task }: { attempt: AttemptView; task: TaskView }) {
  const { comparison: c, signal } = attempt;
  // After a note change, the last result still shows, but as history.
  const before = task.outdated ? `Last test, notes v${attempt.noteVersion}. ` : "";
  if (signal.kind === "blocked") return <p className="mt-2 text-sm text-soft">{before}The notes point to a file that Josh&rsquo;s account cannot open.</p>;
  if (!c) return <p className="mt-2 text-sm text-soft">{before}The stand-in could not finish this job from the notes.</p>;
  if (signal.kind === "matched") {
    return (
      <p className="num mt-2 text-sm text-soft">
        {before}
        {latestRound(task).map((a) => a.comparison && (
          <span key={a.id}>{month(a.period)}: {a.comparison.realCount} {task.verb}, {amount(a.comparison.realTotal, task.unit)}. </span>
        ))}
        Same as Megan.
      </p>
    );
  }
  return (
    <>
    {before && <p className="mt-2 text-sm text-soft">{before}</p>}
    <dl className="num mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-md bg-rule text-sm">
      {[
        { who: `Stand-in, ${month(attempt.period)}`, count: c.ourCount, total: c.ourTotal, tone: "text-gap" },
        { who: `Megan, ${month(attempt.period)}`, count: c.realCount, total: c.realTotal, tone: "" },
      ].map((side) => (
        <div key={side.who} className="bg-[#f6f8f9] px-3 py-2.5">
          <dt className="text-soft">{side.who}</dt>
          <dd className={`font-bold ${side.tone}`}>{side.count} {task.verb}</dd>
          <dd>{amount(side.total, task.unit)}</dd>
        </div>
      ))}
    </dl>
    </>
  );
}

/** What a matching result does not settle: guesses that happened to be right, and access that runs out. */
function Caveats({ task }: { task: TaskView }) {
  const guesses = provenGuesses(task);
  if (!guesses.length && !task.temporaryAccess.length) return null;
  return (
    <div className="mt-2 grid gap-1 rounded-md bg-wait-wash px-3 py-2 text-sm text-wait">
      {guesses.length > 0 && <p><span className="font-semibold">It matched, but the stand-in had to guess:</span> {guesses.join(" ")}</p>}
      {task.temporaryAccess.map((a) => (
        <p key={a.documentTitle}>Josh&rsquo;s access to &ldquo;{a.documentTitle}&rdquo; {a.expired ? "ended" : "ends"} on {date(a.expiresAt)}. Arrange lasting access before the next month-end.</p>
      ))}
    </div>
  );
}

function Work({ attempt, task }: { attempt: AttemptView; task: TaskView }) {
  const [all, setAll] = useState(false);
  const rows = all ? attempt.rows : attempt.rows.slice(0, 6);
  return (
    <div className="mt-3 border-t border-rule pt-3 text-sm">
      <p className="text-soft">
        {month(attempt.period)}, notes v{attempt.noteVersion}. {attempt.tokens > 0 ? `${count(attempt.tokens)} tokens, ${(attempt.ms / 1000).toFixed(1)} s. ` : ""}
        {task.attemptCount} {task.attemptCount === 1 ? "attempt" : "attempts"} so far.
      </p>
      {attempt.guesses.length > 0 && task.status !== "proven" && (
        <div className="mt-2 rounded-md bg-wait-wash px-3 py-2 text-wait">
          <p className="font-semibold">The stand-in had to guess</p>
          {attempt.guesses.map((g) => <p key={g}>{g}</p>)}
        </div>
      )}
      {rows.length > 0 && (
        <table className="num mt-3 w-full">
          <thead>
            <tr className="text-left text-soft">
              <th className="pb-1 font-medium">Record</th>
              <th className="pb-1 text-right font-medium">{task.unit === "USD" ? "Amount" : "Units"}</th>
              <th className="pb-1 pl-4 font-medium">Because of</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.ref}-${i}`} className="border-t border-rule">
                <td className="py-1.5 pr-3">{r.label}</td>
                <td className="py-1.5 text-right">{task.unit === "USD" ? amount(r.value, "USD") : count(r.value)}</td>
                <td className="py-1.5 pl-4 font-mono text-xs text-soft">{r.noteLines.join(" ") || "no note"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {attempt.rows.length > 6 && (
        <button className="mt-2 min-h-8 font-medium text-cobalt hover:underline" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${attempt.rows.length}`}
        </button>
      )}
    </div>
  );
}
