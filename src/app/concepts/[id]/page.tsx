import Link from "next/link";
import { notFound } from "next/navigation";
import { dayOf } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CLAIM_TYPES } from "@/lib/claims";
import { MARK_STATES, conceptName, getConcept } from "@/lib/concepts";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { AUTHORITY_LEVELS, TOPICS } from "@/lib/sources";
import { MarkBadges } from "../../claims/marks";
import { Badges } from "../../sources/badges";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Concept");

const count = (n: number, one: string) => `${n.toLocaleString("en-CA")} ${n === 1 ? one : `${one}s`}`;

export default async function ConceptPage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const concept = await getConcept(db(), (await params).id);
  if (!concept) notFound();
  const claims = concept.claims.reduce((n, group) => n + group.claims.length, 0);
  const sources = concept.sources.reduce((n, level) => n + level.sources.length, 0);

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/concepts" className="underline underline-offset-4">All concepts</Link></p>
        <p className="mt-3 text-sm text-muted">Concept · {concept.topics.map((t) => TOPICS[t]).join(", ")}</p>
        <h1 className="mt-1 font-semibold text-3xl">{conceptName(concept)}</h1>
        <p className="mt-3 text-sm"><span className="text-muted">Filed here: </span>{concept.takesIn}.</p>

        {concept.related.length > 0 && (
          <section aria-label="Related concepts" className="mt-6">
            <h2 className="text-sm text-muted">Related concepts</h2>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {concept.related.map((r) => <li key={r.id}><Link href={`/concepts/${r.id}`} className="underline underline-offset-4">{conceptName(r)}</Link></li>)}
            </ul>
          </section>
        )}

        <section aria-label="Claims" className="mt-10">
          <h2 className="font-semibold text-xl">{claims === 0 ? "Claims" : `Claims (${claims.toLocaleString("en-CA")})`}</h2>
          {claims === 0 ? <p className="mt-3 text-muted">No claim is filed under this concept yet.</p> : (
            <>
              <p className="mt-1 text-sm text-muted">
                Grouped by the strongest check each has passed: a specialist&rsquo;s confirmation, then your reading, then the system&rsquo;s check of the quotes. A claim stands in one group and shows every mark
                it carries. A flagged claim, and one whose source has changed, stand at the end whatever else they carry.
              </p>
              <nav aria-label="Groups" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {concept.claims.map((group) => <a key={group.state} href={`#${group.state}`} className="underline underline-offset-4">{MARK_STATES[group.state]} {group.claims.length}</a>)}
              </nav>
            </>
          )}
          {concept.claims.map((group) => (
            <div key={group.state} className="mt-6">
              <h3 id={group.state} className="scroll-mt-4 font-medium">{MARK_STATES[group.state]} ({group.claims.length})</h3>
              <ul className="mt-2 border-t border-line">
                {group.claims.map((c) => (
                  <li key={c.id} className="border-b border-line py-3">
                    <Link href={`/claims/${c.id}`} className="font-semibold text-[1.0625rem] underline-offset-4 hover:underline">{c.statement}</Link>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                      <span>{CLAIM_TYPES[c.type]} · as of {dayOf(c.asOf)}</span>
                      <MarkBadges claim={c} />
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section aria-label="Sources" className="mt-10">
          <h2 className="font-semibold text-xl">{sources === 0 ? "Sources" : `Sources (${sources})`}</h2>
          {sources === 0 ? <p className="mt-3 text-muted">The claims filed here quote no source yet.</p> : <p className="mt-1 text-sm text-muted">The sources these claims quote, the law first.</p>}
          {concept.sources.map((level) => (
            <div key={level.authorityLevel} className="mt-6">
              <h3 className="font-medium">{AUTHORITY_LEVELS[level.authorityLevel]} ({level.sources.length})</h3>
              <ul className="mt-2 border-t border-line">
                {level.sources.map((s) => (
                  <li key={s.id} className="border-b border-line py-3">
                    <Link href={`/sources/${s.id}`} className="font-medium underline-offset-4 hover:underline">{s.title}</Link>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                      <span>{count(s.claims, "claim")} here quote it</span>
                      <Badges source={s} />
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </Work>
    </>
  );
}
