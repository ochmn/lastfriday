import { rehearsalId, respond } from "@/lib/http";
import { exportMarkdown } from "@/lib/view";

export async function GET(_request: Request, ctx: RouteContext<"/api/rehearsals/[id]/handover">) {
  return respond(async () => {
    const markdown = await exportMarkdown(rehearsalId((await ctx.params).id));
    return new Response(markdown, {
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": 'attachment; filename="handover.md"',
      },
    });
  });
}
