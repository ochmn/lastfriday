import { Wordmark } from "@/components/brand";
import { StartButton } from "@/components/start-button";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-5 sm:px-8">
      <header><Wordmark /></header>
      <main className="py-24">
        <h1 className="text-3xl font-bold tracking-tight">This rehearsal is not here</h1>
        <p className="mt-3 mb-6 text-soft">The link may be incomplete, or the rehearsal was removed.</p>
        <StartButton label="Start a new rehearsal" />
      </main>
    </div>
  );
}
