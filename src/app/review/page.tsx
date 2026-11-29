import Link from "next/link";
import { MarkBadges, TakeOff } from "@/app/claims/marks";
import { OpinionNote, SetAside } from "@/app/claims/opinions";
import { momentAt } from "@/app/day";
import { Help } from "@/app/explain/help";
import { quiet } from "@/app/field";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CLAIM_TYPES } from "@/lib/claims";
import { db } from "@/lib/db";
import { REVIEW_PER_PAGE, reviewCount, reviewQueue } from "@/lib/review";
import { ownerOrLogin } from "@/lib/owner";
import { TOPICS } from "@/lib/sources";
import { first } from "../sources/filter-select";

export const dynamic = "force-dynamic";
// The help icon asks a model for an explanation from this page, and the app waits up to a minute for it.
export const maxDuration = 75;
export const generateMetadata = titled("Review queue");

export default async function Review({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const page = Math.max(1, Math.floor(Number(first((await searchParams).page))) || 1);
  const waiting = await reviewQueue(db(), page);
  const total = await reviewCount(db());
  const pages = Math.ceil(total / REVIEW_PER_PAGE);

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-3xl">Review queue</h1>
        <p className="mt-2 text-sm text-muted">
          Claims you flagged because the passage does not say what the claim says, and claims the second opinion disagrees with or is unsure of. Put the evidence right on the claim&rsquo;s page, or delete the claim. Clear the flag when it is
          put right, and the claim waits in the <Link href="/reading" className="underline underline-offset-4">reading queue</Link> again. An opinion you do not share can be set aside. One that was right goes when the evidence is put right and the model, asked again, agrees.
        </p>
        <p className="mt-6 text-sm font-medium">{total === 0 ? "Nothing waits for review." : total === 1 ? "1 claim waits for review" : `${total.toLocaleString("en-CA")} claims wait for review`}</p>

        <ul className="mt-4 border-t border-line">
          {waiting.map((c) => (
            <li key={c.id} className="border-b border-line py-4">
              <Link href={`/claims/${c.id}`} className="font-semibold text-[1.0625rem] underline-offset-4 hover:underline">{c.statement}</Link>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <span>Claim {c.id} · {CLAIM_TYPES[c.type]} · {c.topics.map((t) => TOPICS[t]).join(", ")}</span>
                <MarkBadges claim={c} />
                <Help kind="CLAIM" id={c.id} />
              </p>
              {c.flag && (
                <>
                  <blockquote className="mt-3 border-l-2 border-danger pl-3">{c.flag.note}</blockquote>
                  <p className="mt-1 text-sm text-muted">Flagged on {momentAt(c.flag.at)} by {c.flag.who}</p>
                </>
              )}
              {c.doubt && (
                <div className="mt-3">
                  <p className="mb-1 text-sm text-muted">Second opinion</p>
                  <OpinionNote opinion={c.doubt} />
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Link href={`/reading?claim=${c.id}`} className={quiet}>Open its passages</Link>
                {c.flag && <TakeOff claim={c.id} mark="FLAGGED">Clear the flag</TakeOff>}
                {c.doubt && <SetAside opinion={c.doubt} />}
              </div>
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center gap-4 text-sm">
            <span className="text-muted">Page {page} of {pages}</span>
            {page > 1 && <Link href={`/review?page=${page - 1}`} className="underline underline-offset-4">Previous</Link>}
            {page < pages && <Link href={`/review?page=${page + 1}`} className="underline underline-offset-4">Next</Link>}
          </nav>
        )}
      </Work>
    </>
  );
}
