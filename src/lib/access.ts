// The one access rule: a session is let in only when its email is OWNER_EMAIL.
export class AccessDenied extends Error {
  constructor() {
    super("Access denied");
  }
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

export function isOwner(email: string | null | undefined, ownerEmail: string | null | undefined): boolean {
  const owner = norm(ownerEmail);
  return owner !== "" && norm(email) === owner;
}

// The local preview (scripts/preview.ts) shows the screens without sign-in, on a throwaway database. It is on
// only when PREVIEW_WITHOUT_LOGIN is "1", and never in an app built for production or running on the host:
// there the switch does nothing, whoever set it.
export function previewing(env: Record<string, string | undefined>): boolean {
  return env.PREVIEW_WITHOUT_LOGIN === "1" && env.NODE_ENV !== "production" && !env.VERCEL && !env.VERCEL_ENV;
}

type AuthClient = {
  getUser(): Promise<{ data: { user: { email?: string | null } | null } }>;
  signOut(): Promise<unknown>;
};

// Call at the top of every page and server operation. Returns the owner's email,
// or signs a foreign session out and throws.
export async function requireOwner(auth: AuthClient, ownerEmail: string | null | undefined): Promise<string> {
  const { data } = await auth.getUser();
  const email = data.user?.email;
  if (data.user && isOwner(email, ownerEmail)) return norm(email);
  if (data.user) await auth.signOut();
  throw new AccessDenied();
}
