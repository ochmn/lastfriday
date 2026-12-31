import { Wordmark } from "@/components/brand";
import { NoteText } from "@/components/notes";
import { StartButton } from "@/components/start-button";

const NOTE = [
  { id: "L2", text: "Open [supplier-invoices]. Pay every invoice marked approved, for the full amount.", gap: false },
  { id: "L3", text: "Skip anything marked disputed. Purchasing chases those.", gap: false },
  { id: "", text: "Nothing here about the warehouse rent, which never arrives as an invoice.", gap: true },
];

export default function Home() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-5 py-5 sm:px-8">
      <header><Wordmark /></header>
      <main className="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[1.05fr_1fr]">
        <div>
          <h1 className="text-5xl leading-[1.02] font-bold tracking-tight sm:text-6xl">
            Friday is Megan&rsquo;s last day.
          </h1>
          <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-soft">
            Her handover notes look complete. LastFriday has an AI <span className="whitespace-nowrap">stand-in</span> do her real work using only those notes, then
            compares it with what she actually did. Every place it goes wrong becomes one question, asked while she is
            still here to answer.
          </p>
          <div className="mt-8"><StartButton label="Rehearse Megan's handover" /></div>
          <p className="mt-4 text-sm text-soft">Demo with a made-up company. No sign-up.</p>
        </div>

        <figure className="overflow-hidden rounded-lg border border-rule bg-paper">
          <figcaption className="flex items-baseline justify-between border-b border-rule px-5 py-3 text-sm">
            <span className="font-semibold">Pay suppliers</span>
            <span className="text-soft">Handover notes</span>
          </figcaption>
          <ol>
            {NOTE.map((n) => (
              <li key={n.id || "gap"} className={`grid grid-cols-[4px_2.75rem_1fr] ${n.gap ? "bg-gap-wash" : ""}`}>
                <span className={n.gap ? "bg-gap" : "bg-rule"} />
                <span className="pt-3 text-center font-mono text-xs text-soft">{n.id}</span>
                <span className={`py-2.5 pr-5 leading-relaxed ${n.gap ? "text-gap" : ""}`}><NoteText text={n.text} /></span>
              </li>
            ))}
          </ol>
          <dl className="num grid grid-cols-2 border-t border-rule text-sm">
            <div className="border-r border-rule px-5 py-4">
              <dt className="text-soft">From the notes alone</dt>
              <dd className="mt-1 text-xl font-bold">14 payments</dd>
              <dd className="text-soft">$48,200</dd>
            </div>
            <div className="px-5 py-4">
              <dt className="text-soft">What Megan really paid</dt>
              <dd className="mt-1 text-xl font-bold">15 payments</dd>
              <dd className="text-soft">$51,700</dd>
            </div>
          </dl>
        </figure>
      </main>
    </div>
  );
}
