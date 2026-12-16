"use client";
import { useFormStatus } from "react-dom";

/** A submit button that disables itself and says so while the form is being sent, so a second click cannot send the same one-time code twice. */
export function SubmitButton({ children, busy = "Please wait…" }: { children: React.ReactNode; busy?: string }) {
  const { pending } = useFormStatus();
  return <button className="btn" disabled={pending} aria-busy={pending}>{pending ? busy : children}</button>;
}
