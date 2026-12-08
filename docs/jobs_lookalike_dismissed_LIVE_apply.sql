-- PASTE into Supabase SQL editor (project csfllzzastacofsvcdsc). Safe to run twice.

-- Jobs redesign Screen 11 (docs/jobs-section-full-review.md E2): look-alike job pairs the owner marked
-- "They're different — don't show this pair again". job_a < job_b so a pair is stored once.
create table if not exists public.maintenance_job_lookalike_dismissed (
  job_a uuid not null references public.maintenance_service_categories(id) on delete cascade,
  job_b uuid not null references public.maintenance_service_categories(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (job_a, job_b),
  check (job_a < job_b)
);

create index if not exists maintenance_job_lookalike_dismissed_job_b_idx
  on public.maintenance_job_lookalike_dismissed (job_b);

alter table public.maintenance_job_lookalike_dismissed enable row level security;
revoke all on public.maintenance_job_lookalike_dismissed from anon, authenticated;
grant select, insert, delete on public.maintenance_job_lookalike_dismissed to service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261208160418', 'job_lookalike_dismissed') ON CONFLICT (version) DO NOTHING;
