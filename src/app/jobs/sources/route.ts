import { db } from "@/lib/db";
import { gateway } from "@/lib/gateway";
import { mayWork, workOne } from "@/lib/ingestion";
import { fromTheWeb } from "@/lib/versions";

export const dynamic = "force-dynamic";
// One run fetches one document, cuts it into passages and makes them searchable. A long Act takes minutes.
export const maxDuration = 300;

// The scheduled job that works the queue of sources asked for from the app: one request per run. The schedule
// lives in the app's own database (supabase/schedule.sql), which calls this address while something waits.
// Nobody signs in here, so the proxy lets the call through and the caller shows the job's key instead.
export async function POST(request: Request) {
  if (!(await mayWork(db(), request.headers.get("authorization")))) return new Response(null, { status: 401 });
  return Response.json({ worked: await workOne(db(), fromTheWeb, gateway(db())) });
}
