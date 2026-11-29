import { NEUTRAL_NAME } from "@/lib/firm";
import { LoginForm } from "./form";

export default function LoginPage() {
  return (
    <main lang="en" className="mx-auto max-w-sm px-4 py-16">
      <h1 className="font-semibold text-3xl">{NEUTRAL_NAME}</h1>
      <p className="mt-2 text-muted">Sign in with a one-time code sent to your email.</p>
      <LoginForm />
    </main>
  );
}
