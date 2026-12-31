"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RehearsalAction } from "@/app/api/rehearsals/[id]/route";
import type { RehearsalView, TaskKey } from "@/lib/types";
import { AccessLog } from "./access-log";
import { Wordmark } from "./brand";
import { Inbox } from "./inbox";
import { Jobs } from "./jobs";
import { Notes } from "./notes";
import { StartButton } from "./start-button";

const POLL_MS = 1_200;

export type Act = (action: RehearsalAction, key: string) => Promise<boolean>;

export function Rehearsal({ initial }: { initial: RehearsalView }) {
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [focus, setFocus] = useState<TaskKey | null>(null);
  // Responses can arrive out of order; only the most recently sent request may update the page.
  const latest = useRef(0);
  const inFlight = useRef(0);
  const missed = useRef(false);
  const [failedPolls, setFailedPolls] = useState(0);

  const load = useCallback(async (init?: RequestInit) => {
    const ticket = ++latest.current;
    const response = await fetch(`/api/rehearsals/${initial.id}`, { cache: "no-store", ...init }).catch(() => {
      throw new Error("The connection was lost. Check it and try again.");
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) throw new Error(body?.error ?? "The server did not answer. Try again.");
    setFailedPolls(0);
    if (ticket === latest.current) setView(body);
    else missed.current = true;
  }, [initial.id]);

  // The browser may restore an old copy of this page, for example after Back.
  useEffect(() => {
    const timer = setTimeout(() => load().catch(() => {}), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const running = view.tasks.some((t) => t.status === "running");
  const drafting = view.tasks.some((t) => t.drafting);
  useEffect(() => {
    if (!running && !drafting && busy.size === 0) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      // While an action is in flight its own response is the newest state.
      if (busy.size === 0) await load().catch(() => setFailedPolls((n) => n + 1));
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [running, drafting, busy, load]);

  const act: Act = useCallback(async (action, key) => {
    setProblem(null);
    setBusy((b) => new Set(b).add(key));
    inFlight.current++;
    try {
      await load({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action) });
      return true;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Something went wrong. Try again.");
      await load().catch(() => {});
      return false;
    } finally {
      inFlight.current--;
      // Two actions overlapped, so neither answer may hold both changes. Ask once more.
      if (inFlight.current === 0 && missed.current) {
        missed.current = false;
        load().catch(() => {});
      }
      setBusy((b) => {
        const next = new Set(b);
        next.delete(key);
        return next;
      });
    }
  }, [load]);

  const total = view.tasks.length;
  const proven = view.tasks.filter((t) => t.status === "proven").length;
  const untouched = view.tasks.every((t) => t.status === "untested");
  const done = proven === total;
  const written = view.tasks.filter((t) => view.notes.some((n) => n.task === t.key)).length;
  const waiting = view.questions.length + view.edits.length + view.access.length;
  const lasting = view.tasks.every((t) => t.temporaryAccess.length === 0);
  const message = problem ?? (failedPolls >= 2 ? "The connection was lost. Trying again…" : null);

  return (
    <div className="mx-auto max-w-[96rem] px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
        <Wordmark />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {view.mode === "simulated" ? (
            <span className="rounded-md bg-wait-wash px-2.5 py-1 font-medium text-wait">Simulated stand-in: no AI model is connected</span>
          ) : (
            <span className="text-soft">Stand-in model: <span className="font-mono text-xs text-ink">{view.model}</span></span>
          )}
          <StartButton label="Start over" className="btn-plain" />
        </div>
      </header>

      <section className="grid items-end gap-6 rounded-lg bg-ink px-6 py-6 text-white md:grid-cols-[1fr_auto] md:px-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {done ? "Megan can leave on Friday." : "Friday is Megan’s last day."}
          </h1>
          <p className="mt-2 max-w-[44rem] text-white/75">
            {done
              ? `Every job was done from the notes alone and matched her real results in two different months.${lasting ? "" : " One thing is left: Josh’s file access is only temporary."}`
              : `Her notes cover ${written === total ? "all six" : `${written} of ${total}`} jobs. A stand-in will do each one using only the notes, and we compare it with what she really did.`}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
          <Meter label="Written" value={written} total={total} tone="bg-white/60" />
          <Meter label="Proven" value={proven} total={total} tone="bg-[#5fd39d]" />
          {done ? (
            <a className="btn bg-white text-ink hover:bg-desk" href={`/api/rehearsals/${view.id}/handover`} download>Download the handover</a>
          ) : (
            <button
              className="btn bg-white text-ink enabled:hover:bg-desk"
              disabled={running || busy.has("run-all") || view.edits.length === total}
              onClick={() => act({ type: "run" }, "run-all")}
            >
              {running ? "Rehearsing…" : untouched ? "Rehearse all jobs" : "Rehearse all again"}
            </button>
          )}
        </div>
      </section>

      <p role="status" className="sr-only">
        {running ? "Rehearsing." : `${proven} of ${total} jobs proven. ${waiting} waiting for a person.`}
      </p>
      {message && (
        <p role="alert" className="sticky top-2 z-10 mt-4 rounded-md border border-gap bg-gap-wash px-4 py-3 text-sm font-medium text-gap">{message}</p>
      )}

      <main className="mt-4 grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-[1.15fr_1fr_1fr]">
        <Notes view={view} focus={focus} act={act} busy={busy} />
        <Jobs view={view} focus={focus} setFocus={setFocus} act={act} busy={busy} />
        <div className="grid gap-4 lg:col-span-2 lg:grid-cols-2 xl:col-span-1 xl:grid-cols-1">
          <Inbox view={view} act={act} busy={busy} untouched={untouched} running={running} />
          <AccessLog view={view} />
        </div>
      </main>
    </div>
  );
}

function Meter({ label, value, total, tone }: { label: string; value: number; total: number; tone: string }) {
  return (
    <div className="w-32">
      <p className="num flex items-baseline justify-between text-sm">
        <span className="text-white/75">{label}</span>
        <span className="font-semibold">{value} of {total}</span>
      </p>
      <div className="mt-2 flex gap-1" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`h-2 flex-1 rounded-[2px] ${i < value ? tone : "bg-white/15"}`} />
        ))}
      </div>
    </div>
  );
}
