import "server-only";
import type { DocRow, PeriodKey, TaskKey } from "../types";
import { roundTo } from "../calc";
import { DOCUMENTS } from "./documents";

/**
 * SEALED: what Megan really did, including the habits missing from the notes.
 *
 * Only the checker may import this file (tests/unit.test.ts enforces it). No agent, prompt, tool or API response reads from here directly.
 */
const rows = (handle: string, period: PeriodKey): DocRow[] => DOCUMENTS.get(handle)!.rows[period];
const num = (v: string | number) => Number(v);

const actual: Record<TaskKey, (p: PeriodKey) => [ref: string, value: number][]> = {
  "supplier-payments": (p) => [
    ...rows("supplier-invoices", p)
      .filter((r) => r.status === "approved")
      .map((r): [string, number] => [r.id, num(r.amount)]),
    ...rows("standing-contracts", p)
      .filter((r) => r.status === "active")
      .map((r): [string, number] => [r.id, num(r.monthly_amount)]),
  ],
  "overdue-reminders": (p) => {
    const onPlan = new Set(rows("payment-plans", p).map((r) => r.customer));
    return rows("receivables", p)
      .filter((r) => num(r.days_overdue) > 14 && !onPlan.has(r.customer))
      .map((r) => [r.id, num(r.amount)]);
  },
  "courier-pay": (p) =>
    rows("courier-log", p).map((r) => [
      r.id,
      num(r.deliveries) * 4.5 + (num(r.deliveries) > 120 ? 50 : 0),
    ]),
  "stock-reorder": (p) =>
    rows("stock-count", p)
      .filter((r) => num(r.on_hand) < num(r.minimum))
      .map((r) => {
        const needed = 2 * num(r.minimum) - num(r.on_hand);
        return [r.id, Math.ceil(needed / num(r.pack_size)) * num(r.pack_size)];
      }),
  "euro-sales": (p) => {
    const closing = num(rows("fx-rates", p).at(-1)!.usd_per_eur);
    return rows("euro-sales", p).map((r) => [r.id, roundTo(num(r.eur) * closing, 2)]);
  },
  "sales-commission": (p) =>
    rows("rep-sales", p).map((r) => [r.id, roundTo((num(r.sales) - num(r.returns)) * 0.08, 2)]),
};

export function sealedResult(task: TaskKey, period: PeriodKey): Map<string, number> {
  return new Map(actual[task](period));
}
