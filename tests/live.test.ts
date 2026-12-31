import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildLiveTeam } from "@/lib/agents/live";
import { db } from "@/lib/db";
import { answerQuestion, claimTasks, createRehearsal, decideEdit, editLine, runClaimed } from "@/lib/engine";
import type { TaskKey } from "@/lib/types";
import { exportMarkdown, rehearsalView } from "@/lib/view";
import { SAMPLE_ANSWERS } from "@/lib/world/company";

/**
 * Drives the live agents through the real AI SDK tool loop with a scripted
 * model. This checks our wiring and safety nets, not how well a model reasons.
 */
type CallOptions = Parameters<MockLanguageModelV4["doGenerate"]>[0];
type Generated = Awaited<ReturnType<MockLanguageModelV4["doGenerate"]>>;

const usage: Generated["usage"] = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const say = (text: string): Generated => ({ content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] });
let calls = 0;
const callTool = (toolName: string, input: unknown): Generated => ({
  content: [{ type: "tool-call", toolCallId: `t${++calls}`, toolName, input: JSON.stringify(input) }],
  finishReason: { unified: "tool-calls", raw: undefined },
  usage,
  warnings: [],
});

const mock = vi.hoisted(() => ({ team: null as unknown }));
vi.mock("@/lib/agents", () => ({ team: () => mock.team }));

let model: MockLanguageModelV4;
let id: string;
function script(reply: (step: number, options: CallOptions, isStandIn: boolean) => Generated) {
  model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const isStandIn = Boolean(options.tools?.length);
      const step = options.prompt.filter((m) => m.role === "tool").length;
      return reply(step, options, isStandIn);
    },
  });
  mock.team = buildLiveTeam(model, "mock", true);
}
const run = async (task: TaskKey) => {
  await runClaimed(id, await claimTasks(id, [task]));
  return (await rehearsalView(id)).tasks.find((t) => t.key === task)!;
};
/** Rows of the last opened file, as the model sees them. */
const lastRows = (options: CallOptions) =>
  JSON.parse(JSON.stringify(options.prompt).match(/"rows":(\[.*?\])/)![1]) as Record<string, string | number>[];

beforeEach(async () => {
  id = await createRehearsal();
});

const oneRowEach = (step: number, options: CallOptions): Generated => {
  if (step === 0) return callTool("openFile", { file: "[supplier-invoices]", noteLine: "L2" });
  const rows = lastRows(options).filter((r) => r.status !== "disputed").map((r) => ({ ref: r.id, value: r.amount, noteLines: ["L2"] }));
  return callTool("submitResult", { rows, guesses: [], stuck: null });
};

describe("live agents with a scripted model", () => {
  it("proves a job through the real tool loop and stops after submitting", async () => {
    script((step, options) => {
      if (step === 0) return callTool("openFile", { file: "courier-log", noteLine: "L5" });
      const rows = lastRows(options);
      if (step === 1) return callTool("calculate", { expressions: rows.map((r) => `${r.deliveries}*4.5${Number(r.deliveries) > 120 ? "+50" : ""}`) });
      const values = [...JSON.stringify(options.prompt.at(-1)).matchAll(/"result":([\d.]+)/g)].map((m) => Number(m[1]));
      return callTool("submitResult", { rows: rows.map((r, i) => ({ ref: r.id, value: values[i], noteLines: ["L5", "L6"] })), guesses: [], stuck: null });
    });
    const task = await run("courier-pay");
    expect(task.status).toBe("proven");
    expect(model.doGenerateCalls).toHaveLength(6);
    expect(task.attempts[0].tokens).toBe(45);
  });

  it("asks a safe question and never sends the model the sealed result", async () => {
    script((step, options, isStandIn) => (isStandIn ? oneRowEach(step, options) : say(JSON.stringify({ question: "Do you pay anything that never arrives as an invoice?" }))));
    expect((await run("supplier-payments")).status).toBe("question");
    expect((await rehearsalView(id)).questions[0].text).toBe("Do you pay anything that never arrives as an invoice?");
    expect(JSON.stringify(model.doGenerateCalls.map((c) => c.prompt))).not.toMatch(/CON-11|3,?500\b|51,?700/);
  });

  it("withholds a question that names a sealed amount", async () => {
    script((step, options, isStandIn) => (isStandIn ? oneRowEach(step, options) : say(JSON.stringify({ question: "Did you also pay $3,500 to someone?" }))));
    await run("supplier-payments");
    const view = await rehearsalView(id);
    expect(view.questions[0].text).not.toContain("$3,500");
    expect(view.events.some((e) => e.detail.includes("leak check"))).toBe(true);
  });

  it("falls back to the leaver's words when the scribe invents a number", async () => {
    script((step, options, isStandIn) => {
      if (isStandIn) return oneRowEach(step, options);
      return JSON.stringify(options.prompt).includes("<answer>")
        ? say(JSON.stringify({ changes: [{ lineId: null, text: "Also pay the rent of $9,999 every month." }] }))
        : say(JSON.stringify({ question: "What else do you pay?" }));
    });
    await run("supplier-payments");
    await answerQuestion(id, (await rehearsalView(id)).questions[0].id, SAMPLE_ANSWERS["supplier-payments"]![0].text);
    const [edit] = (await rehearsalView(id)).edits;
    expect(edit.origin).toBe("verbatim");
    expect(JSON.stringify(edit.ops)).not.toContain("$9,999");
    expect(JSON.stringify(edit.ops)).toContain("[standing-contracts]");
  });

  it.each(["stop", "length", "content-filter"] as const)("does not blame the notes when a reply ends early (%s)", async (unified) => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    script(() => ({ ...say("I am not sure"), finishReason: { unified, raw: undefined } }));
    const task = await run("courier-pay");
    quiet.mockRestore();
    expect(task.status).toBe("error");
    expect((await rehearsalView(id)).questions).toEqual([]);
  });

  it("turns a stand-in that reports being stuck into a question", async () => {
    script((_, __, isStandIn) => (isStandIn ? callTool("submitResult", { rows: [], guesses: [], stuck: "No file is named." }) : say(JSON.stringify({ question: "Where should I start with this job?" }))));
    expect((await run("courier-pay")).status).toBe("question");
  });

  it("lets the model correct a badly cited row before the result counts", async () => {
    script((step, options) => {
      if (step === 0) return callTool("openFile", { file: "courier-log", noteLine: "L5" });
      const rows = lastRows(options).map((r) => ({ ref: r.id, value: Number(r.deliveries) * 4.5 + (Number(r.deliveries) > 120 ? 50 : 0), noteLines: step === 1 ? ["L5, L6"] : ["L5", "L6"] }));
      return callTool("submitResult", { rows, guesses: [], stuck: null });
    });
    expect((await run("courier-pay")).status).toBe("proven");
    expect((await rehearsalView(id)).events.some((e) => !e.allowed && e.detail.includes("not a note line"))).toBe(true);
  });

  it("shows a guess that happened to be right, on screen and in the handover", async () => {
    script((step, options) => {
      if (step === 0) return callTool("openFile", { file: "courier-log", noteLine: "L5" });
      const rows = lastRows(options).map((r) => ({ ref: r.id, value: Number(r.deliveries) * 4.5 + (Number(r.deliveries) > 120 ? 50 : 0), noteLines: ["L5"] }));
      return callTool("submitResult", { rows, guesses: ["I assumed returns count as deliveries."], stuck: null });
    });
    expect((await run("courier-pay")).status).toBe("proven");
    expect(await exportMarkdown(id)).toContain("I assumed returns count as deliveries.");
  });

  it("never shows a name from a file the stand-in did not open", async () => {
    script((step, _, isStandIn) =>
      isStandIn ? callTool("submitResult", { rows: [{ ref: "CON-11-1", value: 1, noteLines: ["L2"] }], guesses: [], stuck: null }) : say(JSON.stringify({ question: "What else do you pay?" })));
    const task = await run("supplier-payments");
    expect(task.attempts[0].rows[0].label).toBe("CON-11-1");
    expect(task.attempts[0].signal.kind).toBe("unsupported");
  });

  it("asks again when the notes change while the question is being written", async () => {
    script((step, options, isStandIn) => (isStandIn ? oneRowEach(step, options) : say(JSON.stringify({ question: "What else do you pay?" }))));
    const generate = model.doGenerate;
    model.doGenerate = async (options) => {
      if (!options.tools?.length) await editLine(id, "L3", "Skip anything marked disputed. Also pay active [standing-contracts].");
      return generate(options);
    };
    expect((await run("supplier-payments")).status).toBe("ready");
    expect((await rehearsalView(id)).questions).toEqual([]);
  });

  it("counts drafted notes against the limits, and zero means none", async () => {
    script((step, options, isStandIn) => {
      if (isStandIn) return oneRowEach(step, options);
      return JSON.stringify(options.prompt).includes("<answer>") ? say(JSON.stringify({ changes: [{ lineId: null, text: "Also pay the standing contracts." }] })) : say(JSON.stringify({ question: "What else do you pay?" }));
    });
    await run("supplier-payments");
    vi.stubEnv("DAILY_ATTEMPT_LIMIT", "0");
    const question = (await rehearsalView(id)).questions[0].id;
    await expect(answerQuestion(id, question, "I pay the contracts too.")).rejects.toThrow(/limit/);
    expect((await run("supplier-payments")).error).toMatch(/limit/);
    expect((await rehearsalView(id)).questions).toHaveLength(1);
    vi.unstubAllEnvs();

    for (let i = 0; i < 40; i++) {
      await answerQuestion(id, question, "I pay the contracts too.");
      await decideEdit(id, (await rehearsalView(id)).edits[0].id, false);
    }
    await expect(answerQuestion(id, question, "I pay the contracts too.")).rejects.toThrow(/used all its answers/);
  });

  it("one visitor cannot use up the day for everyone", async () => {
    vi.stubEnv("DAILY_ATTEMPT_LIMIT", "1000");
    script((step, options, isStandIn) => (isStandIn ? oneRowEach(step, options) : say(JSON.stringify({ question: "What else do you pay?" }))));
    id = await createRehearsal("203.0.113.7");
    await (await db()).query(`insert into daily_usage (day, scope, calls) select current_date, visitor, 250 from rehearsals where id = $1`, [id]);
    expect((await run("supplier-payments")).error).toMatch(/You have reached/);
    id = await createRehearsal("203.0.113.8");
    expect((await run("supplier-payments")).status).toBe("question");
    vi.unstubAllEnvs();
  });

  it("recovers from a tool call with a bad shape", async () => {
    script((step, options, isStandIn) => {
      if (!isStandIn) return say(JSON.stringify({ question: "What else do you pay?" }));
      return step === 0 ? callTool("openFile", { document: 7 }) : step === 1 ? callTool("openFile", { file: "supplier-invoices", noteLine: "L2" }) : oneRowEach(step, options);
    });
    expect((await run("supplier-payments")).status).toBe("question");
  });

  it("stops with a message when the model is unavailable, and can be run again", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    script(() => {
      throw new Error("model down");
    });
    const task = await run("courier-pay");
    quiet.mockRestore();
    expect(task.status).toBe("error");
    expect(task.error).toMatch(/Run it again/);
    expect(await claimTasks(id, ["courier-pay"])).toHaveLength(1);
  });

  it("asks for medium effort and refusal fallbacks, and sets no sampling options", async () => {
    script((step, options, isStandIn) => (isStandIn ? oneRowEach(step, options) : say(JSON.stringify({ question: "What else do you pay?" }))));
    await run("supplier-payments");
    const [first] = model.doGenerateCalls;
    expect(first.providerOptions?.anthropic).toMatchObject({ effort: "medium", fallbacks: "default" });
    expect(first.temperature).toBeUndefined();
    expect(first.toolChoice).toEqual({ type: "auto" });
  });
});
