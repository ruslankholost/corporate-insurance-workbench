-- Scenario templates (src/lib/scenarios.ts): the checklist behind a kind of case. A template is written as a
-- file in the repo (scenarios/<id>.json), where it is versioned and reviewed, and loaded here on demand by
-- scripts/load-scenarios.ts. The loader checks the whole form and looks every point of law or tax up in the
-- library before it stores anything; the table keeps the template as the loader accepted it. Of the loader's
-- rules the table itself holds two: the row agrees with its template, and "No insurance" is among the alternatives.

create table public.scenario_templates (
  -- Lowercase words joined by hyphens: the name of the file and the address of the template's page.
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- The topic of study it belongs to: the list of src/lib/sources.ts.
  topic text not null check (topic in
    ('buy-sell', 'key-person', 'corporate-surplus', 'estate-liquidity', 'general-tax', 'insurance-law', 'licensing-conduct', 'privacy-marketing')),
  -- The template: its trigger, required facts, red flags, alternatives, escalation rules, forbidden statements,
  -- the points of law it rests on with their places and words, and the points that wait for a source.
  body jsonb not null,
  -- The hash of the body. Loading a file that has not changed leaves its row as it is.
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  loaded_at timestamptz not null default now(),
  -- The row says of itself what its template says.
  constraint row_and_body_agree check (body->>'id' = id and body->>'topic' = topic),
  -- "No insurance" is an alternative of every template, whatever wrote the row.
  constraint no_insurance_is_an_alternative check (body @? '$.alternatives[*] ? (@.id == "no-insurance")')
);

alter table public.scenario_templates enable row level security;
create policy app_server_all on public.scenario_templates for all to app_server using (true) with check (true);

-- A template is added, and replaced when its file changes. The app does not remove one: a template whose file
-- is gone stays until it is taken out by hand.
grant select, insert on public.scenario_templates to app_server;
grant update (topic, body, sha256, loaded_at) on public.scenario_templates to app_server;
