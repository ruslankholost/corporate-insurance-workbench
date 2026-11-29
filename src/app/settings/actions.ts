"use server";

import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { renameFirm } from "@/lib/firm";
import { ownerOrLogin } from "@/lib/owner";

// Gives the firm the name typed. An empty field takes the name away.
export async function nameFirm(form: FormData) {
  await ownerOrLogin();
  await renameFirm(db(), String(form.get("name") ?? ""));
  refresh();
}
