# Corporate insurance workbench

A private web app for one insurance advisor who works corporate cases: buy-sell between partners, key person, money left in a corporation, and estate liquidity at an owner's death.

It is built for **Canada (federal tax law plus Ontario)**. The code and the method carry over to other places. The knowledge base, the rule versions and the templates do not: for the US you would load your own sources and write your own templates.

The project is paused. It works as far as it was built; see `STATUS.md`.

## What it does

- **Knowledge base with sources.** Laws, CRA folios, regulator rules and insurer technical material are saved exactly as published, cut into passages and made searchable. An answer quotes the passage it rests on, or says the base has none.
- **Case workbench.** You enter a de-identified case (people, corporations, facts). The app lists the issues by template, names the critical facts that are missing, and sets the alternatives side by side, with "No insurance" always one of them. It prints a one-page summary for the client and a page for the accountant.
- **Calculators.** Tax figures come only from calculators that read dated rule versions (`rules/*.json`). The model never calculates tax and never projects policy values.
- **Simulator.** Planned (stage 3 of the spec), not built.

## Stack

Next.js on Vercel, Supabase Postgres, Claude for answers and case analysis, Gemini as a second reading. Tests run on Vitest.

## Run it yourself

1. Create a Supabase project and run `supabase/migrations/` in order. `supabase/schedule.sql` calls the app's job endpoint: put your own URL in it.
2. Copy `.env.example` to `.env.local` and fill it in. `OWNER_EMAIL` is the one address allowed to sign in.
3. `pnpm install`, then `pnpm dev`.
4. Load data: `node --env-file=.env.local scripts/load-sources.ts`, then `load-rules.ts` and `load-scenarios.ts` from the same folder.
5. `pnpm test` and `pnpm typecheck`.

`CLAUDE.md` holds the hard rules the code follows. It is written in Russian, and Claude Code reads it as it is.

## What is not in this copy

- Saved copies of insurer and regulator documents (`sources/raw/car-*`, `sources/raw/reg-*`), because they belong to their publishers. Their cards in `sources/meta/` keep the address, and `node scripts/fetch-source.mjs` downloads them again. Government documents (federal, CRA, Ontario) are included.
- The nightly database backup workflow, which kept dumps as release files: in a public repo anyone could download them. `docs/restore.md` still describes it.
- The working log and the issue history. The two specs are in `docs/spec/`.

## Not advice

This is a study and case-preparation tool. Nothing it shows is tax, legal or insurance advice, and every case still goes to a CPA or a lawyer where the app says so.

## License

MIT, see `LICENSE`.
