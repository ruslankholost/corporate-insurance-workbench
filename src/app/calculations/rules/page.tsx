import Link from "next/link";
import { dayOf } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { torontoDay } from "@/lib/checks";
import { getClaim } from "@/lib/claims";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { RULES, inEffect, listVersions, readBy, type ReadBy, type RuleId } from "@/lib/rules";
import { RuleVersion } from "../version";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Rule versions");

// The rules the calculators work from, version by version, each with the claim it rests on.
export default async function Rules() {
  await ownerOrLogin();
  const versions = await listVersions(db());
  // ponytail: one read for each claim, with its quotes. One read for all of them when the rules are many.
  const claims = await Promise.all(versions.map((v) => (v.claim ? getClaim(db(), v.claim.id) : null)));
  const today = torontoDay(new Date());
  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/calculations" className="underline underline-offset-4">Calculations</Link></p>
        <h1 className="mt-2 font-semibold text-3xl">Rule versions</h1>
        <p className="mt-2 text-sm text-muted">
          A calculator takes its figures from here and from nowhere else. A version applies to the taxation years that begin within its days; a rate that the law gives for the days of a year applies to
          those days themselves, so a year that a change of rate falls inside takes each rate for its own days; a rule the law gives for deaths applies to the deaths within its days. Only an enacted version is ever used. A rule of Ontario says which amounts of the federal Act
          it takes and which it leaves out. Each version rests on a claim of the base; a version whose claim is not source-backed, or is flagged for review, is unverified, and a run that uses it says so.
        </p>
        {versions.length === 0 && <p className="mt-8 text-muted">No rule version has been loaded yet.</p>}

        {(Object.keys(RULES) as RuleId[]).filter((rule) => versions.some((v) => v.rule === rule)).map((rule) => {
          const current = inEffect(versions, rule, today);
          const forToday = ({ year: "a taxation year that begins today", day: "today", death: "a death today" } satisfies Record<ReadBy, string>)[readBy(rule)] + `, ${dayOf(today)}`;
          return (
            <section key={rule} aria-label={RULES[rule].title} className="mt-8">
              <h2 className="font-semibold text-xl">{RULES[rule].title}</h2>
              <p className="mt-1 text-sm text-muted">
                {current.length === 1 ? `For ${forToday}: version ${current[0].version}.` : `No enacted version for ${forToday}.`}
              </p>
              <ul className="mt-2 border-t border-line">
                {versions.map((v, i) => (v.rule === rule ? <RuleVersion key={v.version} version={v} claim={claims[i]} /> : null))}
              </ul>
            </section>
          );
        })}
      </Work>
    </>
  );
}
