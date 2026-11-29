"use client";

import { useActionState } from "react";
import { requestCode, verifyCode, type LoginState } from "./actions";

const input =
  "mt-2 block w-full rounded-md border border-line bg-surface px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const button =
  "mt-6 w-full rounded-md bg-accent px-4 py-2 text-base font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(
    (s, f) => (s.step === "email" ? requestCode(s, f) : verifyCode(s, f)),
    { step: "email", email: "" },
  );

  return (
    <form action={action} className="mt-8">
      {state.step === "email" ? (
        <>
          <label htmlFor="email" className="block text-sm font-medium">Email address</label>
          <input id="email" name="email" type="email" autoComplete="email" required className={input} />
        </>
      ) : (
        <>
          <p className="text-sm text-muted">If this address can sign in, a code has been sent to it. Enter the code below.</p>
          <label htmlFor="code" className="mt-4 block text-sm font-medium">Code from the email</label>
          <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" required className={input} />
        </>
      )}
      {state.error && <p role="alert" className="mt-3 text-sm text-danger">{state.error}</p>}
      <button type="submit" disabled={pending} className={button}>
        {state.step === "email" ? "Email me a code" : "Sign in"}
      </button>
    </form>
  );
}
