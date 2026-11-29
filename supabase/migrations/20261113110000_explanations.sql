-- Explanations from the help icon (src/lib/explanations.ts): what a model wrote, in English and in Russian, to
-- help the advisor read an answer, a claim or a passage. An explanation is a reading aid kept on its own. It is
-- no passage and belongs to no source, so nothing that asks for evidence can name it: a claim's evidence
-- (claim_evidence) points at a passage of a saved copy and at nothing else. The kinds mirror that file.

create table public.explanations (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('ANSWER', 'CLAIM', 'PASSAGE')),
  -- What was put before the model, as the SHA-256 of it. This is the version of the thing explained: while the
  -- thing reads the same, the explanation written for it is shown again; when it reads otherwise, a new one is written.
  version text not null check (version ~ '^[0-9a-f]{64}$'),
  -- The thing it was first written for: the number of an answer or a claim, or the id of a passage. Kept so
  -- that an explanation can be traced; the same words met again elsewhere (a passage in a newer copy) share it.
  written_for text not null,
  english text not null check (btrim(english) <> ''),
  russian text not null check (btrim(russian) <> ''),
  model text not null,
  prompt_version text not null,
  at timestamptz not null default now(),
  unique (kind, version)
);

alter table public.explanations enable row level security;
create policy app_server_all on public.explanations for all to app_server using (true) with check (true);

-- Explanations are added and read. What a model wrote cannot be changed or removed by the app.
grant select, insert on public.explanations to app_server;
