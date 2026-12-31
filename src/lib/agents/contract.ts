import type { EditOp, NoteLine, PeriodKey, Signal, TaskKey } from "../types";
import type { StandInGateway } from "../gateway";
import type { TaskDef } from "../world/company";

/** Each agent receives exactly these fields. The sealed result is in none of them. */
export type StandInBrief = { task: TaskDef; period: PeriodKey; notes: NoteLine[]; gateway: StandInGateway; signal: AbortSignal };
export type QuestionBrief = { task: TaskDef; notes: NoteLine[]; signal: Signal; guesses: string[]; stuck: string | null };
export type ScribeBrief = { task: TaskKey; notes: NoteLine[]; question: string; answer: string; previousProblem: string | null };
export type AccessBrief = { task: TaskDef; documentTitle: string; noteText: string };

export type AgentTeam = {
  mode: "live" | "simulated";
  model: string;
  /** Works through the gateway and submits there. Returns tokens used. */
  standIn(brief: StandInBrief): Promise<number>;
  question(brief: QuestionBrief): Promise<string>;
  scribe(brief: ScribeBrief): Promise<EditOp[]>;
  accessReason(brief: AccessBrief): Promise<{ reason: string; days: number }>;
};
