import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isOwner, previewing } from "@/lib/access";

// Runs before every route (including server actions) except the sign-in page, static files and the scheduled
// jobs under /jobs/, which no person calls: each of those asks for the job's key itself.
// The local preview lets every request through; in production that switch does nothing (src/lib/access.ts).
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (previewing(process.env)) return response;
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const ok = !!data.user && isOwner(data.user.email, process.env.OWNER_EMAIL);
  if (ok) return response;

  if (data.user) await supabase.auth.signOut();
  const denied = request.method === "GET" ? NextResponse.redirect(new URL("/login", request.url)) : new NextResponse(null, { status: 401 });
  response.cookies.getAll().forEach((c) => denied.cookies.set(c));
  return denied;
}

export const config = {
  matcher: ["/((?!login|jobs/|_next/static|_next/image|favicon.ico).*)"],
};
