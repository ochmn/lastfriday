import { notFound } from "next/navigation";
import { Rehearsal } from "@/components/rehearsal";
import { UserError } from "@/lib/engine";
import { rehearsalId } from "@/lib/http";
import type { RehearsalView } from "@/lib/types";
import { rehearsalView } from "@/lib/view";

export default async function RehearsalPage({ params }: PageProps<"/r/[id]">) {
  const { id } = await params;
  let view: RehearsalView;
  try {
    view = await rehearsalView(rehearsalId(id));
  } catch (error) {
    if (error instanceof UserError && error.status === 404) notFound();
    throw error;
  }
  return <Rehearsal initial={view} />;
}
