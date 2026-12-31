import type { Signal } from "../types";
import { PERIOD_LABEL, type TaskDef } from "../world/company";

/** Plain-template question, used when a model question is refused or unavailable. */
export function fallbackQuestion(task: TaskDef, signal: Signal, stuck: string | null): string {
  const month = PERIOD_LABEL[signal.period];
  const counts = `I would have ended up with ${signal.ourCount} ${task.verb} for ${month}. You had ${signal.realCount}.`;
  switch (signal.kind) {
    case "missing_rows":
      return `${counts} Is there anything you include that is not in the file your notes mention, and where would I find it?`;
    case "extra_rows":
      return `${counts} Who or what do you leave out, and where would I look that up?`;
    case "mixed_rows":
      return `${counts} Some of them are different ones. What rule do you use to choose, and where would I look it up?`;
    case "wrong_values":
      return `I got the same ${signal.realCount} ${task.verb} as you for ${month}, but some values are different. Which step in your notes could I be reading differently?`;
    case "unsupported":
      return `I could not point to a file or note for some of my ${task.verb} in ${month}. Where does that part come from?`;
    default:
      return `I could not finish this job for ${month}. ${stuck ?? "Something is missing from the notes."} What should the notes say?`;
  }
}
