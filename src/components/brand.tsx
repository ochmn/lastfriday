import Link from "next/link";

/** A tear-off calendar page, always on Friday. */
export function Wordmark() {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-sm">
      <span aria-hidden className="grid h-8 w-8 grid-rows-[9px_1fr] overflow-hidden rounded-[5px] border border-ink bg-paper text-center">
        <span className="bg-ink" />
        <span className="self-center text-[11px] leading-none font-bold">Fri</span>
      </span>
      <span className="text-lg font-bold tracking-tight">LastFriday</span>
    </Link>
  );
}
