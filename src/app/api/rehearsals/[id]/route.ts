import { after } from "next/server";
import { z } from "zod";
import { answerQuestion, claimTasks, decideAccess, decideEdit, editLine, jobsToRun, runClaimed, UserError } from "@/lib/engine";
import { rehearsalId, respond } from "@/lib/http";
import { TASK_KEYS, type TaskKey } from "@/lib/types";
import { rehearsalView } from "@/lib/view";

export const maxDuration = 300;

const Action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("run"), task: z.enum(TASK_KEYS).optional() }),
  z.object({ type: z.literal("answer"), questionId: z.string().max(60), answer: z.string().max(2_000) }),
  z.object({ type: z.literal("edit"), editId: z.string().max(60), approve: z.boolean(), texts: z.array(z.string().max(1_000)).max(8).optional() }),
  z.object({ type: z.literal("access"), requestId: z.string().max(60), grant: z.boolean() }),
  z.object({ type: z.literal("line"), lineId: z.string().max(12), text: z.string().max(1_000).nullable() }),
]);
export type RehearsalAction = z.infer<typeof Action>;

export async function GET(_request: Request, ctx: RouteContext<"/api/rehearsals/[id]">) {
  return respond(async () => Response.json(await rehearsalView(rehearsalId((await ctx.params).id))));
}

export async function POST(request: Request, ctx: RouteContext<"/api/rehearsals/[id]">) {
  return respond(async () => {
    const id = rehearsalId((await ctx.params).id);
    const parsed = Action.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new UserError("That request was not understood.", 400);
    const action = parsed.data;

    let toRun: readonly TaskKey[] = [];
    switch (action.type) {
      case "run":
        toRun = await jobsToRun(id, action.task && [action.task]);
        break;
      case "answer":
        await answerQuestion(id, action.questionId, action.answer);
        break;
      case "edit": {
        const task = await decideEdit(id, action.editId, action.approve, action.texts);
        if (task) toRun = [task];
        break;
      }
      case "access": {
        const task = await decideAccess(id, action.requestId, action.grant);
        if (task) toRun = [task];
        break;
      }
      case "line":
        await editLine(id, action.lineId, action.text);
        break;
    }
    if (toRun.length) {
      const claimed = await claimTasks(id, toRun);
      // Answer now, keep working after the response. The page polls for progress.
      if (claimed.length) after(() => runClaimed(id, claimed));
    }
    return Response.json(await rehearsalView(id));
  });
}
