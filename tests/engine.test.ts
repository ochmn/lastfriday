import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { answerQuestion, claimTasks, createRehearsal, decideAccess, decideEdit, editLine, jobsToRun, runClaimed, verbatimOps } from "@/lib/engine";
import { db } from "@/lib/db";
import { StandInGateway } from "@/lib/gateway";
import { TASK_KEYS, type TaskKey } from "@/lib/types";
import { exportMarkdown, rehearsalView } from "@/lib/view";
import { INITIAL_NOTES, SAMPLE_ANSWERS } from "@/lib/world/company";

let id: string;
const run = async (tasks: readonly TaskKey[] = TASK_KEYS) => runClaimed(id, await claimTasks(id, tasks));
const status = async () => Object.fromEntries((await rehearsalView(id)).tasks.map((t) => [t.key, t.status]));

async function reply(task: TaskKey, which: 0 | 1) {
  const question = (await rehearsalView(id)).questions.find((q) => q.task === task)!;
  await answerQuestion(id, question.id, SAMPLE_ANSWERS[task]![which].text);
  const edit = (await rehearsalView(id)).edits.find((e) => e.task === task)!;
  expect(await decideEdit(id, edit.id, true)).toBe(task);
  await run([task]);
}

beforeAll(() => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.VERCEL_OIDC_TOKEN;
  delete process.env.DATABASE_URL;
});
beforeEach(async () => {
  id = await createRehearsal();
});

describe("a full rehearsal", () => {
  it("finds the gaps, closes them, and proves every job", async () => {
    await run();
    expect(await status()).toEqual({
      "supplier-payments": "question",
      "overdue-reminders": "question",
      "courier-pay": "proven",
      "stock-reorder": "proven",
      "euro-sales": "question",
      "sales-commission": "access",
    });
    for (const task of ["supplier-payments", "overdue-reminders", "euro-sales"] as const) await reply(task, 0);
    const [request] = (await rehearsalView(id)).access;
    expect(request).toMatchObject({ document: "rep-sales", task: "sales-commission" });
    expect(await decideAccess(id, request.id, true)).toBe("sales-commission");
    await run(["sales-commission"]);
    expect(new Set(Object.values(await status()))).toEqual(new Set(["proven"]));

    const markdown = await exportMarkdown(id);
    expect(markdown).toContain("6 of 6 jobs proven");
    expect(markdown).toContain("[standing-contracts]");
    expect(markdown).toMatch(/Josh's access to "Rep sales report" ends on/);
  });

  it("catches rushed answers that only fit one month", async () => {
    await run(["overdue-reminders", "euro-sales"]);
    for (const task of ["overdue-reminders", "euro-sales"] as const) {
      await reply(task, 1);
      const view = await rehearsalView(id);
      const attempts = view.tasks.find((t) => t.key === task)!.attempts;
      expect(attempts.at(-2)).toMatchObject({ period: "2026-11", signal: { kind: "matched" } });
      expect(attempts.at(-1)!.period).toBe("2026-10");
      expect(attempts.at(-1)!.signal.kind).not.toBe("matched");
      expect(view.questions.find((q) => q.task === task)!.period).toBe("2026-10");
    }
  });

  it("a better answer replaces the rushed one, so the handover never contradicts itself", async () => {
    await run(["euro-sales"]);
    await reply("euro-sales", 1);
    await reply("euro-sales", 0);
    expect((await status())["euro-sales"]).toBe("proven");
    const notes = (await rehearsalView(id)).notes.map((n) => n.text);
    expect(notes).toHaveLength(INITIAL_NOTES.length + 1);
    expect(notes.join(" ")).not.toContain("1.1624");
  });

  it("a proven job stops being proven when its note is removed", async () => {
    await run(["courier-pay"]);
    expect((await status())["courier-pay"]).toBe("proven");
    await editLine(id, "L6", null);
    expect((await status())["courier-pay"]).toBe("ready");
    await run(["courier-pay"]);
    expect((await status())["courier-pay"]).toBe("question");
  });
});

describe("nothing the leaver wrote gets lost", () => {
  it("running everything again leaves jobs with a drafted note alone", async () => {
    await run(["supplier-payments"]);
    await answerQuestion(id, (await rehearsalView(id)).questions[0].id, SAMPLE_ANSWERS["supplier-payments"]![0].text);
    expect(await jobsToRun(id)).toEqual(TASK_KEYS.filter((t) => t !== "supplier-payments"));
    await expect(jobsToRun(id, ["supplier-payments"])).rejects.toThrow(/Approve or reject/);
    await decideEdit(id, (await rehearsalView(id)).edits[0].id, false);
    expect((await rehearsalView(id)).questions[0].previousAnswer).toBe(SAMPLE_ANSWERS["supplier-payments"]![0].text);
    expect(await jobsToRun(id, ["supplier-payments"])).toEqual(["supplier-payments"]);
  });

  it("does not run a job whose note is still being written, unless the writer died", async () => {
    await run(["supplier-payments"]);
    const sql = await db();
    await sql.query(`update questions set status = 'answered', answered_at = now() where rehearsal_id = $1`, [id]);
    expect((await rehearsalView(id)).tasks[0].drafting).toBe(true);
    await expect(jobsToRun(id, ["supplier-payments"])).rejects.toThrow();
    await sql.query(`update questions set answered_at = now() - interval '3 minutes' where rehearsal_id = $1`, [id]);
    expect(await jobsToRun(id, ["supplier-payments"])).toEqual(["supplier-payments"]);
  });

  it("keeps drafted notes when another line is edited", async () => {
    await run(["supplier-payments"]);
    await answerQuestion(id, (await rehearsalView(id)).questions[0].id, SAMPLE_ANSWERS["supplier-payments"]![0].text);
    await editLine(id, "L1", "These are my month-end jobs, in US dollars.");
    expect((await rehearsalView(id)).edits).toHaveLength(1);
    expect((await status())["supplier-payments"]).toBe("edit");
  });

  it("keeps every word of a long answer with cents in it", () => {
    const answer = `Yes, there is a small monthly fee of $12.50 for the bank. ${"I pay each contract that is marked active. ".repeat(16)}Leave out the ended ones.`;
    const ops = verbatimOps(answer);
    expect(ops.length).toBeLessThanOrEqual(3);
    expect(ops.map((o) => o.text).join(" ")).toBe(answer);
  });

  it("limits how many rehearsals one visitor can start, without blocking others", async () => {
    await createRehearsal("198.51.100.9");
    await (await db()).query(`insert into rehearsals (id, visitor) select 'r_x' || n, (select visitor from rehearsals where visitor <> '' order by created_at desc limit 1) from generate_series(1, 499) n`);
    await expect(createRehearsal("198.51.100.9")).rejects.toThrow(/too many/);
    await expect(createRehearsal("198.51.100.10")).resolves.toMatch(/^r_/);
  });

  it("marks a result as history when the notes moved on", async () => {
    await run(["courier-pay", "stock-reorder"]);
    await editLine(id, "L6", null);
    const outdated = (await rehearsalView(id)).tasks.filter((t) => t.outdated).map((t) => t.key);
    expect(outdated).toEqual(["courier-pay"]);
  });

  it("offers a deleted line back, and no sample that does not fit", async () => {
    await editLine(id, "L4", null);
    await run(["overdue-reminders"]);
    const [question] = (await rehearsalView(id)).questions;
    expect(question.samples).toEqual([{ label: "The deleted line", text: INITIAL_NOTES[3].text }]);
  });
});

describe("safety", () => {
  it("never puts a sealed name or amount in front of an agent or in the log", async () => {
    await run(["supplier-payments"]);
    const view = await rehearsalView(id);
    const visible = JSON.stringify([view.questions.map((q) => q.text), view.events, view.tasks[0].attempts.map((a) => [a.signal, a.rows])]);
    expect(visible).not.toMatch(/Elliott|CON-11|3,?500\b/);
  });

  it("refuses files that no note points to, and files outside the account", async () => {
    const gateway = new StandInGateway({ rehearsalId: id, attemptId: "a_test", task: "supplier-payments", period: "2026-11", notes: INITIAL_NOTES });
    expect(await gateway.open("standing-contracts", "L2")).toMatchObject({ ok: false });
    expect(await gateway.open("sealed", "L2")).toMatchObject({ ok: false });
    expect(await gateway.open("rep-sales", "L10")).toMatchObject({ ok: false });
    expect(await gateway.open("supplier-invoices", "L2")).toMatchObject({ ok: true });
    expect([...gateway.deniedDocuments]).toEqual(["rep-sales"]);
    const log = (await rehearsalView(id)).events.filter((e) => e.action === "open file");
    expect(log.filter((e) => !e.allowed)).toHaveLength(3);
  });

  it("an expired grant stops working", async () => {
    await run(["sales-commission"]);
    await decideAccess(id, (await rehearsalView(id)).access[0].id, true);
    await (await db()).query(`update access_requests set expires_at = now() - interval '1 minute' where rehearsal_id = $1`, [id]);
    await run(["sales-commission"]);
    expect((await status())["sales-commission"]).toBe("access");
  });

  it("only one worker can hold a job, and decisions count once", async () => {
    const first = await claimTasks(id, ["supplier-payments"]);
    expect(await claimTasks(id, ["supplier-payments"])).toEqual([]);
    await runClaimed(id, first);
    const [question] = (await rehearsalView(id)).questions;
    const answers = await Promise.allSettled([1, 2].map(() => answerQuestion(id, question.id, "I also pay the standing contracts.")));
    expect(answers.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    const [edit] = (await rehearsalView(id)).edits;
    const decisions = await Promise.allSettled([1, 2].map(() => decideEdit(id, edit.id, true)));
    expect(decisions.filter((d) => d.status === "fulfilled")).toHaveLength(1);
    expect((await rehearsalView(id)).noteVersion).toBe(2);
  });

  it("simultaneous edits to different jobs are both kept", async () => {
    await run(["supplier-payments", "euro-sales"]);
    for (const q of (await rehearsalView(id)).questions) await answerQuestion(id, q.id, SAMPLE_ANSWERS[q.task]![0].text);
    const { edits } = await rehearsalView(id);
    await Promise.all(edits.map((e) => decideEdit(id, e.id, true)));
    const view = await rehearsalView(id);
    expect(view.noteVersion).toBe(3);
    expect(view.notes).toHaveLength(INITIAL_NOTES.length + 2);
    expect(new Set(view.notes.map((n) => n.id)).size).toBe(view.notes.length);
  });

  it("one rehearsal cannot touch another", async () => {
    await run(["supplier-payments"]);
    const [question] = (await rehearsalView(id)).questions;
    const other = await createRehearsal();
    await expect(answerQuestion(other, question.id, "Trying from elsewhere.")).rejects.toThrow(/no longer open/);
  });
});
