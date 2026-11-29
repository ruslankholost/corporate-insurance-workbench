import Link from "next/link";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { first } from "@/app/sources/filter-select";
import { Work } from "@/app/work";
import { ASK_THE_CARRIER, CALCULATORS, NO_CDA_CREDIT, asEntered, getRun } from "@/lib/calculations";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { CdaForm } from "../forms";
import { Estimate } from "../version";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Capital dividend account credit");

// The form of the capital dividend account credit from life insurance proceeds. `?run=12` opens it with what
// run 12 was given, when run 12 is a run of this calculator.
export default async function CdaCredit({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const run = await getRun(db(), Number(first((await searchParams).run)));
  const again = run?.calculator === "cda-life-insurance-proceeds" ? run : null;
  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/calculations" className="underline underline-offset-4">Calculations</Link></p>
        <h1 className="mt-2 font-semibold text-3xl">{CALCULATORS["cda-life-insurance-proceeds"].title}</h1>
        <p className="mt-2 text-sm text-muted">{CALCULATORS["cda-life-insurance-proceeds"].does}</p>
        <Estimate />
        <p className="mt-4 text-sm">{ASK_THE_CARRIER}.</p>
        {again && <p className="mt-4 text-sm text-muted">The fields hold what <Link href={`/calculations/runs/${again.id}`} className="underline underline-offset-4">run {again.id}</Link> was given.</p>}
        <CdaForm start={again ? asEntered(again) : NO_CDA_CREDIT} />
        <p className="mt-8 text-sm text-muted">
          The result shows the credit with the figures used, the assumptions made and the version of the rule, with the claim it rests on.{" "}
          <Link href="/calculations/rules" className="underline underline-offset-4">The rule versions</Link>
        </p>
      </Work>
    </>
  );
}
