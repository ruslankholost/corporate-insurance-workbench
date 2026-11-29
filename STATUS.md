# Status

Paused since 2026-11-16.

Built:

- Stage 1, knowledge base: about 180 sources, passages, search by words and by meaning, answers with quotes, claims with marks ("source-backed", "read by advisor", "specialist-confirmed").
- Stage 2, case workbench: cases, structure, scenario templates (buy-sell, key person, corporate surplus, estate liquidity), analysis, alternatives side by side, specialist reviews, calculators inside a case, memo, case copies. Eight reference cases in `evals/cases.json`; `node --env-file=.env.local scripts/check-cases.ts` re-runs them (about $1.50 a run).
- Readable interface (`docs/spec/40-readable-interface.md`): tickets 41 to 52 done. Next would be 53 (after the owner's death), then 54 to 56.

Not built: stage 3, the simulator.
