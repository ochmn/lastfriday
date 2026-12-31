"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createRehearsal, UserError } from "@/lib/engine";

export async function startRehearsal(): Promise<{ error: string }> {
  let id: string;
  try {
    // On Vercel this header is set by the platform. Elsewhere it may be missing, and only the shared limit applies.
    const address = (await headers()).get("x-forwarded-for")?.split(",")[0].trim();
    id = await createRehearsal(address || null);
  } catch (error) {
    if (error instanceof UserError) return { error: error.message };
    console.error("[lastfriday] could not start a rehearsal", error);
    return { error: "The rehearsal could not be started. Try again." };
  }
  redirect(`/r/${id}`);
}
