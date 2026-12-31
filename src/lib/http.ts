import "server-only";
import { UserError } from "./engine";

/** Runs a handler and turns failures into short messages that are safe to show. */
export async function respond(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[lastfriday] request failed", error);
    return Response.json({ error: "Something went wrong on our side. Try again." }, { status: 500 });
  }
}

export function rehearsalId(raw: string): string {
  if (!/^r_[0-9a-f]{32}$/.test(raw)) throw new UserError("This rehearsal does not exist.", 404);
  return raw;
}
