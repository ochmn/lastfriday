import { it } from "vitest";
import { answerQuestion, claimTasks, createRehearsal, decideAccess, decideEdit, runClaimed } from "@/lib/engine";
import { TASK_KEYS, type TaskKey } from "@/lib/types";
import { rehearsalView } from "@/lib/view";
import { SAMPLE_ANSWERS } from "@/lib/world/company";

/**
 * Plays the whole demo against the real model and reports what happened.
 * Costs money: `pnpm eval`. EVAL_ROUNDS sets how many loops run side by side.
 */
process.loadEnvFile(".env.local");
const ROUNDS = Number(process.env.EVAL_ROUNDS) || 2;

const FIRST_RUN = {
  "supplier-payments": "question",
  "overdue-reminders": "question",
  "courier-pay": "proven",
  "stock-reorder": "proven",
  "euro-sales": "question",
  "sales-commission": "access",
};

async function round(n: number) {
  const id = await createRehearsal();
  const run = async (tasks: readonly TaskKey[]) => runClaimed(id, await claimTasks(id, tasks));
  const status = async () => Object.fromEntries((await rehearsalView(id)).tasks.map((t) => [t.key, t.status]));
  const reply = async (task: TaskKey, which: 0 | 1) => {
    const question = (await rehearsalView(id)).questions.find((q) => q.task === task);
    if (!question) return;
    await answerQuestion(id, question.id, SAMPLE_ANSWERS[task]![which].text);
    const edit = (await rehearsalView(id)).edits.find((e) => e.task === task)!;
    console.log(`#${n} ${task} [${edit.origin}] ${edit.ops.map((o) => `${o.op === "replace" ? `${o.lineId} => ` : "+ "}${o.text}`).join(" | ")}`);
    await decideEdit(id, edit.id, true);
    await run([task]);
  };

  await run(TASK_KEYS);
  const first = await status();
  for (const q of (await rehearsalView(id)).questions) console.log(`#${n} asks: ${q.text}`);

  // The rushed answers must pass November and fail October.
  await Promise.all((["overdue-reminders", "euro-sales"] as const).map((t) => reply(t, 1)));
  const rushed = (await rehearsalView(id)).tasks
    .filter((t) => t.key === "overdue-reminders" || t.key === "euro-sales")
    .map((t) => `${t.key}: ${t.attempts.slice(-2).map((a) => `${a.period} ${a.signal.kind}`).join(", ")}`);

  await Promise.all([
    ...(["supplier-payments", "overdue-reminders", "euro-sales"] as const).map((t) => reply(t, 0)),
    ...(await rehearsalView(id)).access.map(async (a) => {
      await decideAccess(id, a.id, true);
      await run([a.task]);
    }),
  ]);
  const view = await rehearsalView(id);
  const attempts = view.tasks.flatMap((t) => t.attempts);
  console.log(`#${n} rushed answers -> ${rushed.join("; ")}`);
  console.log(`#${n} attempts ${attempts.length}, tokens ${attempts.reduce((a, b) => a + b.tokens, 0)}, slowest ${Math.max(...attempts.map((a) => a.ms))} ms`);
  for (const a of attempts.filter((x) => x.guesses.length)) console.log(`#${n} guess (${a.signal.kind}, ${a.period}): ${a.guesses.join(" ")}`);
  for (const e of view.events.filter((x) => !x.allowed)) console.log(`#${n} refused: ${e.actor} ${e.action} ${e.target}: ${e.detail}`);
  const last = await status();
  console.log(`#${n} finished with ${Object.values(last).filter((s) => s === "proven").length} of 6 proven`);
  return { first, rushed, last, notes: view.notes.map((l) => l.text).join("\n") };
}

it.concurrent.for(Array.from({ length: ROUNDS }, (_, i) => i + 1))("full loop %i", { timeout: 280_000 }, async (n, { expect }) => {
  const { first, rushed, last, notes } = await round(n);
  expect.soft(first).toEqual(FIRST_RUN);
  for (const line of rushed) expect.soft(line).toMatch(/2026-11 matched, 2026-10 (?!matched)/);
  expect(new Set(Object.values(last))).toEqual(new Set(["proven"]));
  // The rushed answers named two customers and one rate. The finished notes must not.
  expect(notes).not.toMatch(/Goldleaf|Union Market|1\.1624/);
});
