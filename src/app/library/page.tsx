import Link from "next/link";
import { redirect } from "next/navigation";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Icon, type IconName } from "@/app/icons";
import { Submit } from "@/app/submit";
import { words } from "@/app/view";
import { Work } from "@/app/work";
import { ownerOrLogin } from "@/lib/owner";
import { serverClient } from "@/lib/supabase/server";
import type { Words } from "@/lib/words";

export const generateMetadata = titled((t) => t.library);

// Every screen that is not one of the three in front, with what it is for.
const shelves = (t: Words): { href: string; name: string; what: string; icon: IconName }[] => [
  { href: "/sources", name: t.sources, what: t.sourcesWhat, icon: "doc" },
  { href: "/search", name: t.search, what: t.searchWhat, icon: "search" },
  { href: "/claims", name: t.claims, what: t.claimsWhat, icon: "claims" },
  { href: "/concepts", name: t.concepts, what: t.conceptsWhat, icon: "tag" },
  { href: "/scenarios", name: t.scenarios, what: t.scenariosWhat, icon: "scenarios" },
  { href: "/calculations/rules", name: t.rules, what: t.rulesWhat, icon: "clock" },
  { href: "/reading", name: t.reading, what: t.readingWhat, icon: "eye" },
  { href: "/review", name: t.review, what: t.reviewWhat, icon: "review" },
  { href: "/settings", name: t.settings, what: t.settingsWhat, icon: "coins" },
  { href: "/library/numbers", name: t.numbers, what: t.numbersWhat, icon: "calculations" },
];

async function signOut() {
  "use server";
  await ownerOrLogin();
  await (await serverClient()).auth.signOut();
  redirect("/login");
}

// The door of the header opens here: the back office in one list, in the language of the plain layer. The
// screens it leads to are in English.
export default async function Library() {
  await ownerOrLogin();
  const t = await words();
  return (
    <>
      <Header />
      <Work className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="text-3xl font-semibold">{t.library}</h1>
        <p className="mt-2 text-muted">{t.libraryWhat}</p>

        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {shelves(t).map(({ href, name, what, icon }) => (
            <li key={href}>
              <Link href={href} className="flex h-full min-h-11 items-start gap-3 rounded-xl border border-line bg-surface p-4 hover:border-accent">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-selected text-accent"><Icon name={icon} size={22} /></span>
                <span className="min-w-0">
                  <span className="block font-semibold">{name}</span>
                  <span className="mt-0.5 block text-sm text-muted">{what}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <form action={signOut} className="mt-10">
          <Submit className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 font-medium hover:border-accent">
            <Icon name="arrow" />
            {t.signOut}
          </Submit>
        </form>
      </Work>
    </>
  );
}
