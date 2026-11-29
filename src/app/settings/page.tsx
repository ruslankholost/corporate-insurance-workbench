import { momentAt, monthAt } from "@/app/day";
import { field } from "@/app/field";
import { shownFirm, titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Submit } from "@/app/submit";
import { Work } from "@/app/work";
import { lastBackup } from "@/lib/backups";
import { db } from "@/lib/db";
import { LONGEST_NAME, NEUTRAL_NAME } from "@/lib/firm";
import { spend } from "@/lib/gateway";
import { ownerOrLogin } from "@/lib/owner";
import { nameFirm } from "./actions";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Settings");

const count = (n: number, one: string) => `${n.toLocaleString("en-CA")} ${n === 1 ? one : `${one}s`}`;

export default async function Settings() {
  await ownerOrLogin();
  const [month, backup, firm] = await Promise.all([spend(db()), lastBackup(db()), shownFirm()]);

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-3xl">Settings</h1>

        <section aria-label="The firm" className="mt-8">
          <h2 className="font-semibold text-xl"><label htmlFor="firm">Name of the firm</label></h2>
          <form action={nameFirm} className="mt-3 flex flex-wrap items-start gap-3">
            <input id="firm" name="name" defaultValue={firm === NEUTRAL_NAME ? "" : firm} placeholder={NEUTRAL_NAME} maxLength={LONGEST_NAME} autoComplete="off" className={`${field} min-h-11 max-w-sm`} />
            <Submit className="min-h-11 rounded-xl bg-accent px-4 font-medium text-on-accent hover:opacity-90">Save the name</Submit>
          </form>
          <p className="mt-2 text-sm text-muted">
            Shown in the header of every screen and on the browser tab. It is kept here and nowhere else, so it can change the day the name is final. Leave the field empty to show “{NEUTRAL_NAME}”.
          </p>
        </section>

        <section aria-label="Model spend" className="mt-8">
          <h2 className="font-semibold text-xl">Model spend in {monthAt(new Date())}</h2>
          <p className="mt-2 font-semibold text-3xl">US${month.cost.toFixed(2)}</p>
          <p className="mt-1 text-sm text-muted">
            {count(month.calls, "call")} to a model since the first of the month. Each is priced when it is made, from the
            provider’s published price per token, so this is an estimate; the provider’s invoice is what is owed.
          </p>
          {month.lines.length > 0 && (
            <ul className="mt-4 border-t border-line">
              {month.lines.map((line) => (
                <li key={`${line.purpose} ${line.model}`} className="border-b border-line py-3">
                  <p className="font-medium">{line.purpose} <span className="font-normal text-muted">· {line.model}</span></p>
                  <p className="mt-1 text-sm text-muted">
                    {count(line.calls, "call")}{line.failed > 0 && ` (${line.failed.toLocaleString("en-CA")} failed)`} · {line.inputTokens.toLocaleString("en-CA")} tokens in · {line.outputTokens.toLocaleString("en-CA")} out · US${line.cost.toFixed(4)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Backups" className="mt-10">
          <h2 className="font-semibold text-xl">Last successful backup</h2>
          {backup ? (
            <>
              <p className={`mt-2 font-semibold text-3xl${backup.late ? " text-danger" : ""}`}>{momentAt(backup.at)}</p>
              {backup.late && <p className="mt-1 text-sm text-danger">That is more than a day and a half ago: a night’s backup did not go through.</p>}
              <p className="mt-1 break-words text-sm text-muted">{Math.round(backup.bytes / 1e6).toLocaleString("en-CA")} MB, kept as {backup.file}.</p>
            </>
          ) : (
            <p className="mt-2 text-danger">No backup has gone through yet.</p>
          )}
          <p className="mt-1 text-sm text-muted">
            Every night the whole database, the saved source files with it, is copied out of the database project into the
            app’s private GitHub repository. A copy counts only after it was restored into a scratch database and came out
            the same as the original, table by table. The 14 newest are kept. How to restore one is written in
            docs/restore.md in the repository.
          </p>
        </section>
      </Work>
    </>
  );
}
