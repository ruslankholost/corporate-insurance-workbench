-- A file downloaded by hand is sent to its request part by part. Until the last part is in, and the whole has
-- been held against the hash the advisor's browser counted, the bytes are not a file yet. This column says
-- that they are, and with what hash: a request is never worked from half a file.
alter table public.source_requests
  add column uploaded_sha256 text check (uploaded_sha256 ~ '^[0-9a-f]{64}$'),
  add constraint only_bytes_that_arrived_have_a_hash check (uploaded_sha256 is null or uploaded is not null);
