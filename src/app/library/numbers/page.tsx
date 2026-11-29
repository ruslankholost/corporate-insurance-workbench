import Link from "next/link";
import { useId } from "react";
import { monthAt } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { MARK_FILTERS } from "@/lib/claims";
import { dashboard } from "@/lib/dashboard";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { STATUSES, type Status } from "@/lib/sources";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("The base in numbers");

const count = (n: number) => n.toLocaleString("en-CA");

// One number of the screen, with what it counts. It opens the list it counts. An urgent one is shown in
// the warning colour.
function Figure({ href, value, label, note, urgent }: { href: string; value: string; label: string; note?: string; urgent?: boolean }) {
  return (
    <li>
      {/* A screen reader says the label, the number, the note. The eye gets the number on top. */}
      <Link href={href} className="flex h-full flex-col rounded-md border border-line bg-surface p-3 hover:border-accent">
        <span className="order-2 text-sm text-muted">{label}</span>{" "}
        <span className={`order-1 font-semibold text-2xl ${urgent ? "text-danger" : ""}`}>{value}</span>{" "}
        {note && <span className="order-3 text-xs text-muted">{note}</span>}
      </Link>
    </li>
  );
}

// Numbers that belong together, under their heading.
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="mt-8">
      <h2 id={heading} className="font-semibold text-xl">{title}</h2>
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{children}</ul>
    </section>
  );
}

// The marks the screen counts claims by. Claims that need re-verification stand with the queues.
const MARKS = ["source-backed", "unverified", "read", "specialist-confirmed", "flagged"] as const;

// The state of the knowledge base and of the cases in numbers: a shelf of the Library, and the home screen
// before the cases took that place. Each number is a link to its list, and the address it gives the list is
// the filter it was counted with (src/lib/dashboard.ts).
export default async function Numbers() {
  await ownerOrLogin();
  const state = await dashboard(db());
  const outdated = state.byMark["needs-reverification"];
  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-3xl">The base in numbers</h1>

        <Group title="Waiting for you">
          <Figure href="/reading" value={count(state.queue.left)} label="Reading queue" note={`${count(state.queue.readToday)} read today`} />
          <Figure href="/review" value={count(state.inReview)} label="Review queue" urgent={state.inReview > 0} />
          <Figure href="/claims?mark=needs-reverification" value={count(outdated)} label={MARK_FILTERS["needs-reverification"]} urgent={outdated > 0} />
        </Group>

        <Group title="Cases">
          <Figure href="/?examples=1" value={count(state.cases)} label="All cases" note="Examples among them" />
        </Group>

        <Group title="Claims">
          <Figure href="/claims" value={count(state.claims)} label="All claims" />
          {MARKS.map((mark) => <Figure key={mark} href={`/claims?mark=${mark}`} value={count(state.byMark[mark])} label={MARK_FILTERS[mark]} />)}
        </Group>

        <Group title="Sources">
          <Figure href="/sources" value={count(state.sources)} label="All sources" />
          {(Object.keys(STATUSES) as Status[]).filter((status) => state.byStatus[status]).map((status) => (
            <Figure key={status} href={`/sources?status=${status}`} value={count(state.byStatus[status]!)} label={STATUSES[status]} />
          ))}
        </Group>

        <Group title="Model spend">
          <Figure href="/settings" value={`US$${state.spend.cost.toFixed(2)}`} label={`In ${monthAt(new Date())}`} note={`${count(state.spend.calls)} ${state.spend.calls === 1 ? "call" : "calls"} to a model`} />
        </Group>
      </Work>
    </>
  );
}
