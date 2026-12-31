import type { NoteLine, PeriodKey, TaskKey } from "../types";

/**
 * A synthetic company. Every person, business and amount here is invented.
 */
export const COMPANY = "Harborline Supply (synthetic company)";
export const LEAVER = "Megan";
export const SUCCESSOR = "Josh";

/** The month being rehearsed, and an older one kept back to catch hard-coded notes. */
export const REHEARSAL_PERIOD: PeriodKey = "2026-11";
export const HOLDOUT_PERIOD: PeriodKey = "2026-10";
export const PERIOD_LABEL: Record<PeriodKey, string> = {
  "2026-11": "November",
  "2026-10": "October",
};

export type TaskDef = {
  key: TaskKey;
  title: string;
  /** What one result row stands for; used in the stand-in's brief. */
  rowMeaning: string;
  valueMeaning: string;
  unit: "USD" | "units";
  verb: string;
};

export const TASKS: Record<TaskKey, TaskDef> = {
  "supplier-payments": {
    key: "supplier-payments",
    title: "Pay suppliers",
    rowMeaning: "one payment to make",
    valueMeaning: "the amount to pay in dollars",
    unit: "USD",
    verb: "payments",
  },
  "overdue-reminders": {
    key: "overdue-reminders",
    title: "Send overdue reminders",
    rowMeaning: "one customer invoice to send a reminder for",
    valueMeaning: "the amount owed in dollars",
    unit: "USD",
    verb: "reminders",
  },
  "courier-pay": {
    key: "courier-pay",
    title: "Calculate courier pay",
    rowMeaning: "one courier to pay",
    valueMeaning: "the total pay in dollars",
    unit: "USD",
    verb: "couriers",
  },
  "stock-reorder": {
    key: "stock-reorder",
    title: "Reorder low stock",
    rowMeaning: "one stock item to reorder",
    valueMeaning: "the number of units to order",
    unit: "units",
    verb: "items",
  },
  "euro-sales": {
    key: "euro-sales",
    title: "Convert euro sales",
    rowMeaning: "one euro sale",
    valueMeaning: "the sale in dollars and cents",
    unit: "USD",
    verb: "sales",
  },
  "sales-commission": {
    key: "sales-commission",
    title: "Calculate sales commission",
    rowMeaning: "one sales rep to pay commission to",
    valueMeaning: "the commission in dollars and cents",
    unit: "USD",
    verb: "reps",
  },
};

const line = (n: number, task: TaskKey | null, text: string): NoteLine => ({
  id: `L${n}`,
  task,
  text,
  since: 1,
});

/** Megan's handover as written: it reads as complete, and it is not. */
export const INITIAL_NOTES: NoteLine[] = [
  line(1, null, "These are my month-end jobs. Each one covers a full calendar month. Amounts are in US dollars unless a line says otherwise."),
  line(2, "supplier-payments", "Open [supplier-invoices]. Pay every invoice marked approved, for the full amount."),
  line(3, "supplier-payments", "Skip anything marked disputed. Purchasing chases those."),
  line(4, "overdue-reminders", "Open [receivables]. Send a reminder for every invoice more than 14 days overdue, for the full amount owed."),
  line(5, "courier-pay", "Open [courier-log]. Pay each courier $4.50 per delivery."),
  line(6, "courier-pay", "A courier with more than 120 deliveries also gets a flat $50 bonus."),
  line(7, "stock-reorder", "Open [stock-count]. Reorder every item whose on-hand count is below its minimum."),
  line(8, "stock-reorder", "Order enough to bring the item up to at least twice its minimum, rounded up to full packs. Write down units, not packs."),
  line(9, "euro-sales", "Open [euro-sales] and convert every sale to dollars with the rates in [fx-rates]. Round to the nearest cent."),
  line(10, "sales-commission", "Open [rep-sales]. For each rep, subtract returns from sales. Commission is 8% of what is left, rounded to the nearest cent."),
];

/** Ready-made replies so a visitor can play the leaver. Clearly labelled in the UI. */
export const SAMPLE_ANSWERS: Partial<Record<TaskKey, { label: string; text: string }[]>> = {
  "supplier-payments": [
    {
      label: "Megan's full answer",
      text: "Yes, the warehouse rent. It never arrives as an invoice. Every month I also pay each active contract in the standing contracts list, for its monthly amount.",
    },
    { label: "A rushed answer", text: "Oh, just add the warehouse rent, $3,500." },
  ],
  "overdue-reminders": [
    {
      label: "Megan's full answer",
      text: "I never remind customers who have agreed a payment plan. They are in the payment plans list, so I leave out every invoice from those customers.",
    },
    { label: "A rushed answer", text: "Just leave out Goldleaf Hotel and Union Market." },
  ],
  "euro-sales": [
    {
      label: "Megan's full answer",
      text: "I use one rate for every sale: the last rate listed for that month, not the rate on the day of the sale.",
    },
    { label: "A rushed answer", text: "I use 1.1624 for everything." },
  ],
};
