-- Visits to jddavenport.com from a coded resume link (api/resume-visit.js writes, JD's Mac reads with the service key).
-- Undo: drop table public.resume_visits;
create table if not exists public.resume_visits (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  code    text not null check (code ~ '^[a-z2-7]{8}$'),
  country text,
  network integer,           -- the network's public number (ASN), e.g. 7922
  device  text not null check (device in ('phone', 'computer', 'bot', 'other')),
  visitor text               -- the same for one address for one UTC day; never the address
);
create index if not exists resume_visits_at on public.resume_visits (at);
alter table public.resume_visits enable row level security;       -- no policy: only the service key gets in
revoke all on public.resume_visits from anon, authenticated;
grant select, insert, delete on public.resume_visits to service_role;
