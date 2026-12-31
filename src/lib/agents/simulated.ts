import "server-only";
import type { DocRow, NoteLine, ResultRow, TaskKey } from "../types";
import { INITIAL_NOTES, SUCCESSOR } from "../world/company";
import { linkHandles, mentionedHandles } from "../world/documents";
import type { AgentTeam, StandInBrief } from "./contract";
import { fallbackQuestion } from "./fallback";

/**
 * A rule-based stand-in used when no model key is configured, and in tests.
 * It reads the notes with simple patterns and goes through the same gateway,
 * checker and guards as the live team. The screen labels it as simulated.
 */
const num = (v: string | number) => Number(v);
const parse = (s: string | undefined) => (s ? Number(s.replace(/,/g, "")) : null);

type Reader = (b: StandInBrief, own: NoteLine[]) => Promise<{ rows: ResultRow[]; guesses?: string[] } | { stuck: string }>;

async function open(b: StandInBrief, own: NoteLine[], handle: string): Promise<{ rows: DocRow[]; line: string } | null> {
  const line = own.find((n) => mentionedHandles(n.text).includes(handle));
  if (!line) return null;
  const result = await b.gateway.open(handle, line.id);
  return result.ok ? { rows: result.rows, line: line.id } : null;
}

const sums = async (b: StandInBrief, expressions: string[]) =>
  (await b.gateway.calculate(expressions)).map((r) => Number(r.result));

const READERS: Record<TaskKey, Reader> = {
  async "supplier-payments"(b, own) {
    const rows: ResultRow[] = [];
    const invoices = await open(b, own, "supplier-invoices");
    const skipDisputed = own.some((n) => /skip.*disputed/i.test(n.text));
    const onlyApproved = own.some((n) => /marked approved/i.test(n.text));
    for (const r of invoices?.rows ?? []) {
      if ((onlyApproved || skipDisputed) && r.status === "disputed") continue;
      rows.push({ ref: r.id, value: num(r.amount), noteLines: [invoices!.line] });
    }
    const contracts = await open(b, own, "standing-contracts");
    for (const r of contracts?.rows ?? []) {
      if (r.status === "active") rows.push({ ref: r.id, value: num(r.monthly_amount), noteLines: [contracts!.line] });
    }
    return rows.length ? { rows } : { stuck: "The notes do not name a file I can work from." };
  },

  async "overdue-reminders"(b, own) {
    const list = await open(b, own, "receivables");
    if (!list) return { stuck: "The notes do not name a list of unpaid invoices." };
    const limitLine = own.find((n) => /more than \d+ days/i.test(n.text));
    const limit = parse(limitLine?.text.match(/more than (\d+) days/i)?.[1]) ?? 0;
    const plans = await open(b, own, "payment-plans");
    const onPlan = new Set((plans?.rows ?? []).map((r) => r.customer));
    const text = own.map((n) => n.text).join(" ").toLowerCase();
    const rows = list.rows
      .filter((r) => num(r.days_overdue) > limit && !onPlan.has(r.customer) && !text.includes(String(r.customer).toLowerCase()))
      .map((r) => ({ ref: r.id, value: num(r.amount), noteLines: [list.line, ...(plans ? [plans.line] : [])] }));
    return { rows };
  },

  async "courier-pay"(b, own) {
    const log = await open(b, own, "courier-log");
    if (!log) return { stuck: "The notes do not name a delivery log." };
    const rate = parse(own.map((n) => n.text.match(/([\d,]+(?:\.\d+)?) per delivery/i)?.[1]).find(Boolean));
    if (!rate) return { stuck: "The notes do not say what a delivery pays." };
    const bonusLine = own.find((n) => /more than \d+ deliveries/i.test(n.text));
    const over = parse(bonusLine?.text.match(/more than (\d+) deliveries/i)?.[1]);
    const bonus = parse(bonusLine?.text.match(/([\d,]+(?:\.\d+)?) bonus/i)?.[1]) ?? 0;
    const values = await sums(b, log.rows.map((r) => `${r.deliveries} * ${rate}${over !== null && num(r.deliveries) > over ? ` + ${bonus}` : ""}`));
    return {
      rows: log.rows.map((r, i) => ({ ref: r.id, value: values[i], noteLines: [log.line, ...(bonusLine ? [bonusLine.id] : [])] })),
    };
  },

  async "stock-reorder"(b, own) {
    const count = await open(b, own, "stock-count");
    if (!count) return { stuck: "The notes do not name a stock file." };
    const howLine = own.find((n) => /twice its minimum/i.test(n.text));
    const packs = own.some((n) => /full packs/i.test(n.text));
    const low = count.rows.filter((r) => num(r.on_hand) < num(r.minimum));
    const values = await sums(b, low.map((r) => {
      const need = `(${howLine ? 2 : 1} * ${r.minimum} - ${r.on_hand})`;
      return packs ? `ceil(${need} / ${r.pack_size}) * ${r.pack_size}` : need;
    }));
    return {
      rows: low.map((r, i) => ({ ref: r.id, value: values[i], noteLines: [count.line, ...(howLine ? [howLine.id] : [])] })),
      guesses: howLine ? [] : ["The notes do not say how much to order, so I ordered up to the minimum."],
    };
  },

  async "euro-sales"(b, own) {
    const sales = await open(b, own, "euro-sales");
    const rates = await open(b, own, "fx-rates");
    if (!sales || !rates) return { stuck: "The notes do not name both the sales and the rates." };
    const lastLine = own.find((n) => /(last|closing|final|month-end) (listed )?rate|rate (from|on) the last day/i.test(n.text));
    const fixedLine = own.find((n) => /use ([\d,]+\.\d+) for/i.test(n.text));
    const fixed = parse(fixedLine?.text.match(/use ([\d,]+\.\d+) for/i)?.[1]);
    const values = await sums(b, sales.rows.map((r) => {
      const sameDay = rates.rows.find((x) => x.date === r.date);
      const rate = lastLine ? rates.rows.at(-1)!.usd_per_eur : (fixed ?? (sameDay ?? rates.rows[0]).usd_per_eur);
      return `round(${r.eur} * ${rate}, 2)`;
    }));
    const rule = lastLine ?? fixedLine;
    return {
      rows: sales.rows.map((r, i) => ({ ref: r.id, value: values[i], noteLines: [sales.line, ...(rule ? [rule.id] : [])] })),
      guesses: rule ? [] : ["The notes do not say which day's rate to use, so I used the rate on the day of each sale."],
    };
  },

  async "sales-commission"(b, own) {
    const statement = await open(b, own, "rep-sales");
    if (!statement) return { stuck: "I could not open the rep sales report." };
    const percent = parse(own.map((n) => n.text.match(/(\d+)%/)?.[1]).find(Boolean));
    if (!percent) return { stuck: "The notes do not give the commission rate." };
    const values = await sums(b, statement.rows.map((r) => `round((${r.sales} - ${r.returns}) * ${percent} / 100, 2)`));
    return { rows: statement.rows.map((r, i) => ({ ref: r.id, value: values[i], noteLines: [statement.line] })) };
  },
};

export const simulatedTeam: AgentTeam = {
  mode: "simulated",
  model: "rule-based simulator",

  async standIn(brief) {
    const own = brief.notes.filter((n) => n.task === brief.task.key);
    const outcome = await READERS[brief.task.key](brief, own);
    await brief.gateway.submit(
      "stuck" in outcome
        ? { rows: [], guesses: [], stuck: outcome.stuck }
        : { rows: outcome.rows, guesses: outcome.guesses ?? [], stuck: null },
    );
    return 0;
  },
  question: async (brief) => fallbackQuestion(brief.task, brief.signal, brief.stuck),
  async scribe({ task, notes, answer }) {
    // An earlier answer that names no file was in place when the job failed again, so the new answer takes its line.
    const failed = notes.findLast(
      (n) => n.task === task && mentionedHandles(n.text).length === 0 && !INITIAL_NOTES.some((first) => first.id === n.id),
    );
    const text = linkHandles(answer);
    return [failed ? { op: "replace", lineId: failed.id, text } : { op: "add", text }];
  },
  accessReason: async ({ task, documentTitle }) => ({
    reason: `${SUCCESSOR} needs to read the ${documentTitle.toLowerCase()} to do "${task.title}".`,
    days: 7,
  }),
};
