import Link from "next/link";
import { torontoDay } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CLAIM_TYPES } from "@/lib/claims";
import { ownerOrLogin } from "@/lib/owner";
import { TOPICS } from "@/lib/sources";
import { saveClaim } from "../actions";
import { ClaimFields } from "../fields";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("New claim");

export default async function NewClaim() {
  await ownerOrLogin();
  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/claims" className="underline underline-offset-4">All claims</Link></p>
        <h1 className="mt-3 font-semibold text-3xl">New claim</h1>
        <p className="mt-2 text-sm text-muted">
          A claim saved here has no evidence and shows as unverified until words from a source are attached to it. To start from the source instead, open a passage in the reader and select the words to quote.
        </p>
        <form action={saveClaim} className="mt-6 space-y-4">
          <ClaimFields types={Object.entries(CLAIM_TYPES)} topics={Object.entries(TOPICS)} asOf={torontoDay(new Date())} />
          <button type="submit" className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">Save claim</button>
        </form>
      </Work>
    </>
  );
}
