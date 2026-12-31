import type { PeriodKey, TaskView } from "./types";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", trailingZeroDisplay: "stripIfInteger" });
const plain = new Intl.NumberFormat("en-US");
const day = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "America/Los_Angeles" });

export const count = (value: number) => plain.format(value);
/** "$48,200", "$1,398.40" or "248 units". */
export const amount = (value: number, unit: TaskView["unit"]) => (unit === "USD" ? usd.format(value) : `${plain.format(value)} units`);
export const date = (iso: string) => day.format(new Date(iso));
export const month = (period: PeriodKey) => (period === "2026-11" ? "November" : "October");

/** Attempts made with the newest tested notes, one per month at most. */
export const latestRound = (task: TaskView) => {
  const version = task.attempts.at(-1)?.noteVersion;
  return (["2026-11", "2026-10"] as const).flatMap((p) => task.attempts.findLast((a) => a.period === p && a.noteVersion === version) ?? []);
};
/** A result can match by a lucky guess. These are shown next to "Proven" so nobody has to go looking. */
export const provenGuesses = (task: TaskView) => [...new Set(latestRound(task).flatMap((a) => a.guesses))];
