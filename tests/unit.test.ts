import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calculate } from "@/lib/calc";
import { check, leaksSealedResult } from "@/lib/checker";
import { applyOps, rejectEdit } from "@/lib/guards";
import type { Submission } from "@/lib/types";
import { INITIAL_NOTES } from "@/lib/world/company";
import { DOCUMENTS, linkHandles } from "@/lib/world/documents";

describe("calculator", () => {
  it("respects precedence and functions", () => {
    expect(calculate("2 + 3 * 4")).toBe(14);
    expect(calculate("-(2 + 3) * 4")).toBe(-20);
    expect(calculate("ceil((2 * 200 - 140) / 25) * 25")).toBe(275);
    expect(calculate("round(1250 * 1.1624)")).toBe(1_453);
    expect(calculate("round(840 * 1.1512, 2)")).toBe(967.01);
    expect(calculate("round(1.005, 2)")).toBe(1.01);
    expect(calculate("max(1, 2, 3)")).toBe(3);
  });
  it.each(["process.exit()", "constructor(1)", "1 / 0", "2 +", "(1", "1 2", "toString(1)", "", "round(1,250 * 1.15)", "round(3 * 3,592.40)", "ceil(1,250)", "$4 * 2"])("refuses %s", (bad) => {
    expect(() => calculate(bad)).toThrow();
  });
});

describe("checker", () => {
  const approved = DOCUMENTS.get("supplier-invoices")!.rows["2026-11"].filter((r) => r.status === "approved");
  const openedRefs = new Set(DOCUMENTS.get("supplier-invoices")!.rows["2026-11"].map((r) => r.id));
  const submission: Submission = {
    rows: approved.map((r) => ({ ref: r.id, value: Number(r.amount), noteLines: ["L2"] })),
    guesses: [],
    stuck: null,
  };
  const base = { task: "supplier-payments", period: "2026-11", notes: INITIAL_NOTES, openedRefs, accessDenied: false } as const;

  it("reports the missing payment by count only", () => {
    const { signal, comparison } = check({ ...base, submission });
    expect(signal).toEqual({ kind: "missing_rows", period: "2026-11", ourCount: 14, realCount: 15, affected: 1 });
    expect(comparison).toEqual({ ourCount: 14, ourTotal: 48_200, realCount: 15, realTotal: 51_700 });
    expect(JSON.stringify(signal)).not.toMatch(/CON|Elliott|3500/);
  });
  it("fails rows without a citation, or from a file that was never opened", () => {
    const uncited = { ...submission, rows: submission.rows.map((r, i) => (i ? r : { ...r, noteLines: [] })) };
    expect(check({ ...base, submission: uncited }).signal).toMatchObject({ kind: "unsupported", affected: 1 });
    const invented = { ...submission, rows: [...submission.rows, { ref: "CON-11-1", value: 3_500, noteLines: ["L2"] }] };
    expect(check({ ...base, submission: invented }).signal).toMatchObject({ kind: "unsupported", affected: 1 });
  });
  it("fails a citation of another job's note", () => {
    const wrongLine = { ...submission, rows: submission.rows.map((r) => ({ ...r, noteLines: ["L9"] })) };
    expect(check({ ...base, submission: wrongLine }).signal.kind).toBe("unsupported");
  });
  it("counts duplicates as unsupported", () => {
    const twice = { ...submission, rows: [...submission.rows, submission.rows[0]] };
    expect(check({ ...base, submission: twice }).signal.kind).toBe("unsupported");
  });
  it("allows a cent for rounding, but not a whole unit", () => {
    const off = (by: number) => ({ ...submission, rows: submission.rows.map((r, i) => (i ? r : { ...r, value: r.value + by })) });
    expect(check({ ...base, submission: off(0.01) }).signal.affected).toBe(1); // only the missing rent
    expect(check({ ...base, submission: off(0.01) }).signal.kind).toBe("missing_rows");
    const stock = DOCUMENTS.get("stock-count")!.rows["2026-10"];
    const orders: Record<string, number> = { "SK-10-2": 120, "SK-10-3": 28, "SK-10-4": 100 };
    const units = (by: number) => check({
      task: "stock-reorder", period: "2026-10", notes: INITIAL_NOTES, accessDenied: false, openedRefs: new Set(stock.map((r) => r.id)),
      submission: { rows: Object.entries(orders).map(([ref, value]) => ({ ref, value: value + by, noteLines: ["L7"] })), guesses: [], stuck: null },
    }).signal.kind;
    expect(units(0)).toBe("matched");
    expect(units(1)).toBe("wrong_values");
  });
  it("treats an empty result as stuck", () => {
    expect(check({ ...base, submission: null }).signal.kind).toBe("stuck");
  });
});

describe("leak check", () => {
  it("stops names, record ids and amounts from the sealed result", () => {
    for (const text of ["Do you pay Elliott Warehouse?", "What is CON-11-1?", "Is $3,500 rent?", "You paid $51,700.00."]) {
      expect(leaksSealedResult(text, "supplier-payments", "2026-11")).toBe(true);
    }
  });
  it("lets counts through", () => {
    expect(leaksSealedResult("I would have made 14 payments. You made 15. What else do you pay?", "supplier-payments", "2026-11")).toBe(false);
  });
});

describe("note edits", () => {
  const ctx = { task: "supplier-payments", notes: INITIAL_NOTES, answer: "Also pay each active contract." } as const;
  it("accepts a restated answer that links a real file", () => {
    expect(rejectEdit([{ op: "add", text: "Open [standing-contracts] and pay each active contract." }], ctx)).toBeNull();
  });
  it("refuses invented numbers, unknown files and other jobs' lines", () => {
    expect(rejectEdit([{ op: "add", text: "Pay $3,500 for rent." }], ctx)).toMatch(/3500/);
    expect(rejectEdit([{ op: "add", text: "Open [secret-file] first." }], ctx)).toMatch(/secret-file/);
    expect(rejectEdit([{ op: "replace", lineId: "L9", text: "Use the closing rate." }], ctx)).toMatch(/L9/);
    expect(rejectEdit([], ctx)).toBeTruthy();
    expect(rejectEdit([{ op: "replace", lineId: "L3", text: INITIAL_NOTES[2].text }], ctx)).toMatch(/unchanged/);
  });
  it("adds next to the same job and never reuses an id", () => {
    const next = applyOps(INITIAL_NOTES, [{ op: "add", text: "New rule." }], "supplier-payments", 2, 11);
    expect(next.map((n) => n.id).slice(0, 5)).toEqual(["L1", "L2", "L3", "L11", "L4"]);
    expect(INITIAL_NOTES).toHaveLength(10);
  });
  it("keeps approved text when its line was deleted meanwhile", () => {
    const next = applyOps(INITIAL_NOTES.filter((n) => n.id !== "L3"), [{ op: "replace", lineId: "L3", text: "Skip disputed ones." }], "supplier-payments", 2, 11);
    expect(next.find((n) => n.id === "L11")).toMatchObject({ task: "supplier-payments", text: "Skip disputed ones." });
  });
  it("links files that are mentioned by name", () => {
    expect(linkHandles("They are in the payment plans list.")).toBe("They are in [payment-plans].");
  });
});

describe("architecture", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  it("only the checker can read the sealed results", () => {
    const importers = walk("src").filter((f) => /\.tsx?$/.test(f) && /from\s+["'][^"']*\/sealed["']|import\(["'][^"']*sealed/.test(readFileSync(f, "utf8")));
    expect(importers).toEqual([path.join("src", "lib", "checker.ts")]);
  });
  it("no agent imports the checker", () => {
    const importers = walk("src/lib/agents").filter((f) => /checker/.test(readFileSync(f, "utf8").replace(/\/\*[^]*?\*\//g, "")));
    expect(importers).toEqual([]);
  });
});
