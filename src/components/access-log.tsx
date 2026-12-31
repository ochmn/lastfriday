import type { RehearsalView } from "@/lib/types";

export function AccessLog({ view }: { view: RehearsalView }) {
  return (
    <section aria-labelledby="log-title" className="rounded-lg border border-rule bg-paper">
      <div className="border-b border-rule px-5 py-3.5">
        <h2 id="log-title" className="font-bold">What each agent did</h2>
        <p className="mt-0.5 text-sm text-soft">The stand-in can open a file only if a note names it and Josh&rsquo;s account allows it.</p>
      </div>
      {view.events.length === 0 ? (
        <p className="px-5 py-6 text-sm text-soft">Every file opened, calculation made and decision taken will be listed here.</p>
      ) : (
        <ol className="max-h-96 overflow-y-auto text-sm" tabIndex={0} aria-label="Agent activity, newest first">
          {view.events.map((e) => (
            <li key={e.id} className={`border-b border-rule px-5 py-2.5 last:border-0 ${e.allowed ? "" : "bg-gap-wash"}`}>
              <p>
                <span className="font-semibold">{e.actor}</span>{" "}
                {!e.allowed && <span className="font-semibold text-gap">refused: </span>}
                {e.action} <span className="font-mono text-xs">{e.target}</span>
              </p>
              {e.detail && <p className="text-soft">{e.detail}</p>}
            </li>
          ))}
        </ol>
      )}
      {view.eventCount > view.events.length && (
        <p className="border-t border-rule px-5 py-2 text-sm text-soft">Showing the latest {view.events.length} of {view.eventCount}.</p>
      )}
    </section>
  );
}
