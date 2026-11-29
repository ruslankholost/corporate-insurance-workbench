"use server";

import { redirect } from "next/navigation";
import { isOwner, requireOwner, AccessDenied } from "@/lib/access";
import { serverClient } from "@/lib/supabase/server";

export type LoginState = { step: "email" | "code"; email: string; error?: string };

// Same answer for every address, so the form never reveals who is allowed.
// A code is only ever requested for the owner's address, so this is the only account the app can create
// (on the owner's first sign-in). New sign-ups are switched off in the Supabase project after that.
export async function requestCode(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim();
  if (isOwner(email, process.env.OWNER_EMAIL)) {
    const supabase = await serverClient();
    const { error } = await supabase.auth.signInWithOtp({ email });
    // The form answers the same either way; the server log is where a failed send shows up.
    if (error) console.error("sign-in code was not sent:", error.message);
  }
  return { step: "code", email };
}

export async function verifyCode(state: LoginState, form: FormData): Promise<LoginState> {
  const token = String(form.get("code") ?? "").trim();
  const failed = { ...state, error: "That code did not work. Check it and try again, or start over." };
  if (!isOwner(state.email, process.env.OWNER_EMAIL) || !token) return failed;

  const supabase = await serverClient();
  const { error } = await supabase.auth.verifyOtp({ email: state.email, token, type: "email" });
  if (error) return failed;
  try {
    await requireOwner(supabase.auth, process.env.OWNER_EMAIL);
  } catch (e) {
    if (e instanceof AccessDenied) return failed;
    throw e;
  }
  redirect("/");
}
