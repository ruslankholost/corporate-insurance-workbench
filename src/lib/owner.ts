import { redirect } from "next/navigation";
import { AccessDenied, previewing, requireOwner } from "@/lib/access";
import { serverClient } from "@/lib/supabase/server";

// First line of every page and server action: the owner's email, or a trip to the sign-in page.
// In the local preview nobody signs in, and what the owner does there is put down to "preview".
export async function ownerOrLogin(): Promise<string> {
  if (previewing(process.env)) return "preview";
  try {
    return await requireOwner((await serverClient()).auth, process.env.OWNER_EMAIL);
  } catch (e) {
    if (e instanceof AccessDenied) redirect("/login");
    throw e;
  }
}
