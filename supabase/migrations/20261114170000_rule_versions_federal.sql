-- A version of a provincial rule says what it does with amounts of the federal Act: which it takes and which it
-- leaves out, each with the place in its own Act that says so and the place in the federal Act. Both places are
-- among those the version's claim quotes; the loader (src/lib/rules.ts) holds a file to that.
-- A list of { provision, taken, how, by: { source, place }, at: { source, place } }; empty for a federal rule.
alter table public.rule_versions
  add column federal jsonb not null default '[]' check (jsonb_typeof(federal) = 'array');
