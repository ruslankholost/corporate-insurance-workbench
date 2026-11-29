import Link from "next/link";
import { notFound } from "next/navigation";
import { dayAt } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CALCULATORS } from "@/lib/calculations";
import { RELATIONS } from "@/lib/claims";
import { db } from "@/lib/db";
import { SPECIALIST_ROLES } from "@/lib/marks";
import { ownerOrLogin } from "@/lib/owner";
import { NO_INSURANCE, getTemplate, type Cited, type Opened } from "@/lib/scenarios";
import { AUTHORITY_LEVELS, STATUSES, TOPICS } from "@/lib/sources";
import { MarkBadges } from "../../claims/marks";
import { NotYetInForce, passageHref, pinpoint } from "../../sources/[id]/read/reader";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Scenario");

const badge = "inline-block rounded border px-1.5 py-0.5 font-sans text-xs font-medium";
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const heading = "scroll-mt-4 font-semibold text-xl";

// The points of law a part rests on, each a link to the point further down the page. They fold away: the
// template reads as a checklist, and the law behind a line is one press from it.
function Law({ label, ids, template }: { label: string; ids: string[]; template: Opened }) {
  if (ids.length === 0) return null;
  return (
    <details className="mt-1 text-sm">
      <summary className="cursor-pointer py-1 text-muted">{label} ({ids.length})</summary>
      <ul className="mt-1 space-y-2">
        {ids.map((id) => <li key={id}><a href={`#law-${id}`} className="underline underline-offset-4">{template.sources.find((s) => s.id === id)?.point}</a></li>)}
      </ul>
    </details>
  );
}

// The passages of a point, with the quotes that stand in one passage brought together: the passage is named once.
function byPlace(passages: Cited[]): Cited[][] {
  const by = new Map<string, Cited[]>();
  for (const p of passages) by.set(`${p.source} ${p.place}`, [...(by.get(`${p.source} ${p.place}`) ?? []), p]);
  return [...by.values()];
}

// One row of what a comparison shows for an alternative.
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-2 sm:grid sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

export default async function ScenarioPage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const t = await getTemplate(db(), (await params).id);
  if (!t) notFound();
  const critical = t.required_facts.filter((f) => f.critical);
  const parts = [
    ["facts", "Required facts"], ["red-flags", "Red flags"], ["alternatives", "Alternatives"], ["escalations", "Who it goes to"], ["forbidden", "What is never said"], ["law", "Law and tax"],
    ...(t.waiting.length > 0 ? [["waiting", "Waiting for a source"]] : []),
    ...(t.calculators.length > 0 ? [["calculators", "Calculators"]] : []),
  ];

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/scenarios" className="underline underline-offset-4">All scenarios</Link></p>
        <p className="mt-3 text-sm text-muted">Scenario · <Link href={`/scenarios?topic=${t.topic}`} className="underline underline-offset-4">{TOPICS[t.topic]}</Link></p>
        <h1 className="mt-1 font-semibold text-3xl">{t.title}</h1>
        <p className="mt-4 text-sm text-muted">When it applies</p>
        <p className="mt-1">{t.trigger}</p>

        <nav aria-label="Parts" className="mt-6 flex flex-wrap gap-x-4 gap-y-2 border-y border-line py-3 text-sm">
          {parts.map(([id, name]) => <a key={id} href={`#${id}`} className="underline underline-offset-4">{name}</a>)}
        </nav>

        <section aria-labelledby="facts" className="mt-10">
          <h2 id="facts" className={heading}>Required facts ({t.required_facts.length}, {critical.length} critical)</h2>
          <p className="mt-1 text-sm text-muted">What has to be known about such a case. No recommendation is made while a critical fact is missing.</p>
          <ul className="mt-3 border-t border-line">
            {[...critical, ...t.required_facts.filter((f) => !f.critical)].map((f) => (
              <li key={f.id} className="flex items-start justify-between gap-3 border-b border-line py-2">
                <span className="min-w-0">{f.fact}</span>
                {f.critical && <span className={`${badge} shrink-0 border-2 border-ink text-ink`}>Critical</span>}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="red-flags" className="mt-10">
          <h2 id="red-flags" className={heading}>Red flags ({t.red_flags.length})</h2>
          <p className="mt-1 text-sm text-muted">What to look out for in the facts of the case.</p>
          <ul className="mt-3 border-t border-line">
            {t.red_flags.map((r) => (
              <li key={r.id} className="border-b border-line py-3">
                <p>{r.flag}</p>
                <Law label="Why it matters, by the sources" ids={r.law} template={t} />
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="alternatives" className="mt-10">
          <h2 id="alternatives" className={heading}>Alternatives ({t.alternatives.length})</h2>
          <p className="mt-1 text-sm text-muted">Each with what a comparison shows for it. No insurance is always one of them, and the app never picks one. A comparison says which of the facts an alternative turns on a case does not yet have.</p>
          {t.alternatives.map((a) => (
            <article key={a.id} aria-label={a.title} className={`mt-4 rounded-md border p-4 ${a.id === NO_INSURANCE ? "border-ink" : "border-line"}`}>
              <h3 className="font-medium">{a.title}</h3>
              <p className="mt-1">{a.how}</p>
              <dl className="mt-2 divide-y divide-line border-t border-line">
                <Row label="What it addresses">{a.addresses}</Row>
                <Row label="Cash it needs">{a.cash}</Row>
                <Row label="Reviews it needs">{a.reviews.length === 0 ? "None" : a.reviews.map((r) => SPECIALIST_ROLES[r]).join(", ")}</Row>
                <Row label="Carrier illustration">{a.illustration ? "Needed: the premium and any values come from the carrier and from nowhere else." : "Not needed."}</Row>
              </dl>
              <details className="mt-1 text-sm">
                <summary className="cursor-pointer py-1 text-muted">The required facts it turns on ({a.facts.length})</summary>
                <ul className="mt-1 list-disc space-y-1 pl-5">{a.facts.map((id) => <li key={id}>{t.required_facts.find((f) => f.id === id)?.fact}</li>)}</ul>
              </details>
              <Law label="The law and tax behind it" ids={a.law} template={t} />
            </article>
          ))}
        </section>

        <section aria-labelledby="escalations" className="mt-10">
          <h2 id="escalations" className={heading}>Who it goes to ({t.escalations.length})</h2>
          <ul className="mt-3 border-t border-line">
            {t.escalations.map((e) => (
              <li key={e.id} className="border-b border-line py-3 sm:grid sm:grid-cols-[10rem_1fr] sm:gap-4">
                <p className="font-medium">{SPECIALIST_ROLES[e.role]}</p>
                <p className="min-w-0">{e.when}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="forbidden" className="mt-10">
          <h2 id="forbidden" className={heading}>What is never said ({t.forbidden.length})</h2>
          <p className="mt-1 text-sm text-muted">Simplifications that the sources do not bear out. They stay out of an analysis and out of a talk with a client.</p>
          <ul className="mt-3 border-t border-line">
            {t.forbidden.map((f) => (
              <li key={f.id} className="border-b border-line py-3">
                <p><span className={`${badge} mr-2 border-danger text-danger`}>Not said</span>&ldquo;{f.statement}&rdquo;</p>
                <Law label="What the sources say instead" ids={f.law} template={t} />
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="law" className="mt-10">
          <h2 id="law" className={heading}>Law and tax ({t.sources.length})</h2>
          <p className="mt-1 text-sm text-muted">
            Each point opens to the passages it rests on, with the words there. A point is the template&rsquo;s reading and carries no mark; the claims of the base that quote the same passage are listed under it
            with theirs.
          </p>
          {t.sources.map((s) => {
            const passages = byPlace(s.passages);
            const claims = new Set(s.passages.flatMap((p) => p.claims.map((c) => c.id))).size;
            const gone = s.passages.some((p) => !p.found);
            // How the sources of the point stand, when not all of them are current: an archived bulletin is seen as one before it is opened.
            const standing = [...new Set(s.passages.flatMap((p) => (p.status && p.status !== "CURRENT" ? [p.status] : [])))];
            return (
              <article key={s.id} id={`law-${s.id}`} className="mt-4 scroll-mt-4 border-t border-line pt-4">
                <h3 className="font-semibold text-[1.0625rem]">{s.point}</h3>
                {gone && <p className="mt-2 text-sm text-danger">The newest copy of a source no longer bears this point out as it is quoted. The point waits to be checked again.</p>}
                {/* The passages and the claims that quote them fold away, so the page reads as the list of points. */}
                <details open={gone} className="mt-1">
                  <summary className="cursor-pointer py-1 text-sm text-muted">
                    {count(passages.length, "passage")}{claims > 0 && ` · ${count(claims, "claim")} of the base ${claims === 1 ? "quotes" : "quote"} ${passages.length === 1 ? "it" : "them"}`}
                    {standing.map((status) => <span key={status} className={`${badge} ml-2 ${status === "UNKNOWN" ? "border-line text-muted" : "border-danger text-danger"}`}>{STATUSES[status]}</span>)}
                  </summary>
                  <ul className="mt-2 space-y-4">
                    {passages.map((quoted) => {
                      const p = quoted[0];
                      const where = p.unit ? pinpoint({ ...p, unit: p.unit, place: p.where }) : "";
                      return (
                        <li key={`${p.source} ${p.place}`}>
                          {/* A plain link, so the browser itself goes to the passage and marks it. */}
                          {p.title === null ? <p className="font-medium">{p.source}</p> : (
                            <a href={p.unit ? passageHref(p.source, p.unit, p.place) : `/sources/${p.source}`} className="font-medium underline underline-offset-4">
                              {p.title}{where && <span className="font-semibold"> · {where}</span>}
                            </a>
                          )}
                          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                            {p.authorityLevel && <span>{AUTHORITY_LEVELS[p.authorityLevel]}</span>}
                            {p.status && p.status !== "CURRENT" && <span className={`${badge} ${p.status === "UNKNOWN" ? "border-line text-muted" : "border-danger text-danger"}`}>{STATUSES[p.status]}</span>}
                            {p.notInForce && <NotYetInForce />}
                          </p>
                          {quoted.map((q, i) => <blockquote key={i} className="mt-2 border-l-2 border-line pl-3 font-semibold">{q.words}</blockquote>)}
                          {quoted.some((q) => !q.found) && (
                            <p data-not-found className="mt-2 text-sm text-danger">
                              {p.title === null ? "This source is not in the library." : "These words are not at this place in the newest copy of the source."} The point waits to be checked again.
                            </p>
                          )}
                          {p.claims.length > 0 ? (
                            <div className="mt-2">
                              <p className="text-sm text-muted">Claims that quote this passage</p>
                              <ul className="mt-1 space-y-2">
                                {p.claims.map((c) => (
                                  <li key={`${c.id}-${c.relation}`} className="text-sm">
                                    <Link href={`/claims/${c.id}`} className="underline-offset-4 hover:underline">{c.statement}</Link>
                                    {/* What the passage does for the claim comes first: a claim it contradicts is not taken for one it supports. */}
                                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-muted">{RELATIONS[c.relation]}</span><MarkBadges claim={c} /></span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : quoted.every((q) => q.found) && <p className="mt-2 text-sm text-muted">No claim of the base quotes this passage yet.</p>}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              </article>
            );
          })}
        </section>

        {t.waiting.length > 0 && (
          <section aria-labelledby="waiting" className="mt-10">
            <h2 id="waiting" className={heading}>Waiting for a source ({t.waiting.length})</h2>
            <p className="mt-1 text-sm text-muted">Points the saved sources do not cover yet. Nothing in the template rests on them, and the base does not establish them.</p>
            <ul className="mt-3 border-t border-line">
              {t.waiting.map((w, i) => (
                <li key={i} className="border-b border-line py-3">
                  <p>{w.point}</p>
                  <p className="mt-1 text-sm text-muted">{w.needs}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {t.calculators.length > 0 && (
          <section aria-labelledby="calculators" className="mt-10">
            <h2 id="calculators" className={heading}>Calculators ({t.calculators.length})</h2>
            <p className="mt-1 text-sm text-muted">The calculators that apply to such a case. A case offers them under the issue, with the inputs taken from its facts and its structure, and their results stand in the comparison of the alternatives named here.</p>
            <ul className="mt-3 border-t border-line">
              {t.calculators.map((c) => (
                <li key={c.id} className="border-b border-line py-3">
                  <Link href={`/calculations/${c.id}`} className="font-medium underline-offset-4 hover:underline">{CALCULATORS[c.id].title}</Link>
                  <p className="mt-1 text-sm">{CALCULATORS[c.id].does}</p>
                  <p className="mt-1 text-sm text-muted">Belongs to: {c.alternatives.map((id) => t.alternatives.find((a) => a.id === id)?.title ?? id).join("; ")}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="mt-10 text-sm text-muted">Loaded on {dayAt(t.loadedAt)} from <code>scenarios/{t.id}.json</code>.</p>
      </Work>
    </>
  );
}
