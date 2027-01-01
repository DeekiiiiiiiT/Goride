-- Roam Plug: what someone paid for their car that is neither fuel nor a service. A part, a wash, parking, a toll.
-- docs/plans/plug-simpler.md, "Data and server".
create table explorer.car_cost (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references explorer.profile (user_id) on delete cascade,
  vehicle_id uuid not null references explorer.user_vehicle (id) on delete cascade,
  kind text not null check (kind in ('part', 'wash', 'parking', 'toll', 'other')),
  name text check (length(name) between 1 and 80),
  place text check (length(place) between 1 and 80),
  paid_on date not null,
  amount numeric(12, 2) not null check (amount > 0),
  -- The shop's own money, when it came from a hold. Empty: the money of the country they live in, as with fuel.
  money text check (length(money) between 1 and 8),
  -- The hold it was for. Only a number: holds are deleted after 90 days and this stays.
  hold_ask_id uuid,
  sent_key uuid,
  created_at timestamptz not null default now(),
  unique (user_id, sent_key),
  unique (user_id, hold_ask_id)
);
create index car_cost_vehicle on explorer.car_cost (vehicle_id, paid_on desc);
comment on table explorer.car_cost is 'What a Roam Plug person paid for their car besides fuel and services. Read and written by the explorer function only.';
alter table explorer.car_cost enable row level security;
revoke all on explorer.car_cost from public, anon, authenticated;
grant select, insert, update, delete on explorer.car_cost to service_role;
