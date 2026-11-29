-- Search by meaning, and the record of every call the app makes to a model.

create extension if not exists vector with schema extensions;
-- The vector type and its operators live in that schema; the app names them in full (extensions.halfvec).
grant usage on schema extensions to app_server;

-- What a passage means, as an embedding model reads it together with the headings and the passages it sits
-- under. One row per passage that has enough words of its own to mean something; the app fills it
-- (src/lib/search.ts) and never changes it.
create table public.passage_embeddings (
  passage_id uuid primary key references public.passages (id),
  -- As on the passage's search entry, so a search can filter without joining it.
  source_version_id uuid not null references public.source_versions (id),
  not_in_force boolean not null,
  -- The model that wrote the vector. A question is compared only with vectors of the model that read it.
  model text not null,
  -- Half precision: 768 numbers in 1.5 kB, which keeps the row in the table itself.
  embedding extensions.halfvec(768) not null
);

create index passage_embeddings_copy on public.passage_embeddings (source_version_id);

alter table public.passage_embeddings enable row level security;
create policy app_server_all on public.passage_embeddings for all to app_server using (true) with check (true);
grant select, insert on public.passage_embeddings to app_server;

-- One row per call to a model, written by the Model Gateway (src/lib/gateway.ts) when the call ends.
create table public.model_calls (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  model text not null,
  -- What the call was for: "search query", "search rerank", "passage embedding".
  purpose text not null,
  input_tokens integer not null,
  output_tokens integer not null,
  latency_ms integer not null,
  -- Estimated from the provider's published price on the day of the call, in US dollars.
  cost_usd numeric(12, 6) not null,
  -- Why the call failed; null when it answered.
  error text
);

create index model_calls_at on public.model_calls (at);

alter table public.model_calls enable row level security;
create policy app_server_all on public.model_calls for all to app_server using (true) with check (true);
grant select, insert on public.model_calls to app_server;
