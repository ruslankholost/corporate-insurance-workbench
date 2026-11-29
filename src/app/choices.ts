"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { ownerOrLogin } from "@/lib/owner";
import { KEPT, PRESENTING } from "@/lib/shell";
import { languageOf } from "@/lib/words";

// A choice stays in the browser for a year: across pages and across visits.
const kept = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 24 * 60 * 60 } as const;

// The language switch of the header: the plain layer is shown in this language from now on.
export async function speak(lang: string) {
  await ownerOrLogin();
  (await cookies()).set(KEPT.lang, languageOf(lang), kept);
  refresh();
}

// The Present switch of the header. It is told which way to go, so a second tap on the way changes nothing.
export async function present(on: boolean) {
  await ownerOrLogin();
  const jar = await cookies();
  if (on === true) jar.set(KEPT.present, PRESENTING, kept);
  else jar.delete(KEPT.present);
  refresh();
}
