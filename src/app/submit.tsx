"use client";

import { useFormStatus } from "react-dom";

// The button of a form. While the form is on its way it cannot be pressed again, so one tap makes one change.
export function Submit({ className, children }: { className: string; children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={`${className} disabled:opacity-60`}>{children}</button>;
}
