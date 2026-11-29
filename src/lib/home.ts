// The home screen: the advisor's own cases as cards, newest first, and one line for the month. Examples and
// reference cases are kept under a filter. What of it a client may see is decided here: the outcome of a case,
// the examples and their count, the month line and every cost are the advisor's alone.
import { newestIssues } from "./analysis.ts";
import type { Outcome, Topic } from "./cases.ts";
import type { Db } from "./db.ts";
import { counted } from "./problems.ts";
import { plainLayers } from "./scenarios.ts";
import type { View } from "./shell.ts";

// A case on the home screen. `review`: what its newest analysis found, counted as the second step of the case
// counts it (src/lib/problems.ts): the problems, and the critical facts still open; null for a case not reviewed
// yet. `outcome`: null while a client is looking. `step`: the step of the case the card opens, which is the
// one the case had reached: the last, once it is reviewed; until then the first, which stands on the question
// that is open. No card opens the second step, since that step reviews a case by itself, and a review costs.
// ponytail: where the advisor last stood in a case is not kept. A case that has changed since its review
// opens on the first step all the same: the last step sends it there (src/app/cases/[id]/next/page.tsx).
export type Card = { id: number; title: string; topic: Topic | null; opened: Date; outcome: Outcome | null; example: boolean; review: { problems: number; questions: number } | null; step: 1 | 4 };
// The advisor's own cases in one calendar month, as Toronto counts it: how many were opened, how many went on,
// how many were closed without a sale, and what the calls to models made for them cost, in US dollars. A case
// counts as gone on or closed in the month its outcome was set.
export type Month = { opened: number; wentOn: number; closed: number; cost: number };
// `month` and `examples` (how many examples the filter holds back or shows): null while a client is looking.
export type Home = { cards: Card[]; month: Month | null; examples: number | null };

// `examples`: the filter; a tool, so it shows nothing while a client is looking. `now`: the moment whose month
// the line is for.
// ponytail: every case on one page. Pages when the advisor has hundreds of cases.
export async function home(db: Db, view: View, { examples, now = new Date() }: { examples: boolean; now?: Date }): Promise<Home> {
  const cases = await db.query<Omit<Card, "review" | "step"> & { outcome: Outcome }>(
    `select id::int as id, title, topic, created_at as opened, outcome, example from cases where $1 or not example order by id desc`,
    [examples && !view.presenting],
  );
  // ponytail: a card counts the newest analysis of its case, also when the case has changed since; the step
  // then reviews it anew and may count otherwise. Telling that here means reading every case whole.
  const [found, library] = await Promise.all([newestIssues(db, cases.rows.map((c) => c.id)), plainLayers(db)]);
  const cards = cases.rows.map((c): Card => {
    const issues = found.get(c.id);
    return { ...c, outcome: view.presenting ? null : c.outcome, review: issues ? counted(issues, library) : null, step: issues ? 4 : 1 };
  });
  if (view.presenting) return { cards, month: null, examples: null };
  // The month begins and ends at midnight in Toronto, which is not always the same number of hours from the
  // world clock: the two ends are worked out there and then brought back.
  const { rows } = await db.query<Month & { examples: number }>(
    `with span as (select first at time zone 'America/Toronto' as starts, (first + interval '1 month') at time zone 'America/Toronto' as ends
                   from (select date_trunc('month', $1::timestamptz at time zone 'America/Toronto') as first) m),
          own as (select * from cases where not example)
     select (select count(*) from own, span where created_at >= starts and created_at < ends)::int as opened,
            (select count(*) from own, span where outcome = 'WENT_ON' and outcome_at >= starts and outcome_at < ends)::int as "wentOn",
            (select count(*) from own, span where outcome = 'CLOSED' and outcome_at >= starts and outcome_at < ends)::int as closed,
            (select coalesce(sum(k.cost_usd), 0) from model_calls k join own on own.id = k.case_id, span where k.at >= starts and k.at < ends)::float8 as cost,
            (select count(*) from cases where example)::int as examples`,
    [now],
  );
  const { examples: held, ...month } = rows[0];
  return { cards, month, examples: held };
}
