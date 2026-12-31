"use client";
import { useActionState } from "react";
import { startRehearsal } from "@/app/actions";

export function StartButton({ label, className = "btn-main" }: { label: string; className?: string }) {
  const [state, action, pending] = useActionState(startRehearsal, null);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <button className={className} disabled={pending}>{pending ? "Opening…" : label}</button>
      {state?.error && <p role="alert" className="text-sm text-gap">{state.error}</p>}
    </form>
  );
}
