import Link from "next/link";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { first } from "@/app/sources/filter-select";
import { Work } from "@/app/work";
import { CALCULATORS, NO_BUSINESS_LIMIT, asEntered, getRun } from "@/lib/calculations";
import { torontoDay } from "@/lib/checks";
import { db } from "@/lib/db";
import { money } from "@/lib/money";
import { ownerOrLogin } from "@/lib/owner";
import { inEffect, listVersions } from "@/lib/rules";
import { BusinessLimitForm } from "../forms";
import { Estimate } from "../version";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Business limit, federal and Ontario");

// The form of the business limit, federal and Ontario: one set of figures for both sides. `?run=12` opens it
// with what run 12 was given, when run 12 is a run of this calculator, to run it again with other figures.
export default async function BusinessLimit({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const [run, versions] = await Promise.all([getRun(db(), Number(first((await searchParams).run))), listVersions(db())]);
  const again = run?.calculator === "federal-business-limit" ? run : null;
  // The whole limit of a year that begins today, for the hint under the field.
  const today = inEffect(versions, "federal-business-limit", torontoDay(new Date()))[0];
  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/calculations" className="underline underline-offset-4">Calculations</Link></p>
        <h1 className="mt-2 font-semibold text-3xl">{CALCULATORS["federal-business-limit"].title}</h1>
        <p className="mt-2 text-sm text-muted">{CALCULATORS["federal-business-limit"].does}</p>
        <Estimate />
        {again && <p className="mt-4 text-sm text-muted">The fields hold what <Link href={`/calculations/runs/${again.id}`} className="underline underline-offset-4">run {again.id}</Link> was given.</p>}
        <BusinessLimitForm start={again ? asEntered(again) : NO_BUSINESS_LIMIT} whole={today ? money(today.figures.limit) : null} unverified={today?.unverified ?? false} />
        <p className="mt-8 text-sm text-muted">
          The result shows the federal limit and Ontario’s side by side, each worked out from its own rules, with the figures used, the assumptions made and the versions of the rules, each with the claim it rests on.{" "}
          <Link href="/calculations/rules" className="underline underline-offset-4">The rule versions</Link>
        </p>
      </Work>
    </>
  );
}
