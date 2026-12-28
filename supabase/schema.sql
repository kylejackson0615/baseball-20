-- Run once in the Supabase SQL editor (or with psql).

-- Games hold the secret player, so no browser role may read them. Only the server's service key can.
create table if not exists public.games (
  id uuid primary key,
  owner text not null,
  state jsonb not null,
  version integer not null default 1,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists games_owner_active on public.games (owner, active);
alter table public.games enable row level security;
revoke all on public.games from anon, authenticated;

-- Finished games. A signed-in user can read only their own rows. Only the server can write.
create table if not exists public.results (
  game_id uuid primary key,
  guest_id text,
  user_id uuid references auth.users (id) on delete cascade,
  data jsonb not null,
  finished_at timestamptz not null default now()
);
create index if not exists results_user on public.results (user_id, finished_at);
create index if not exists results_guest on public.results (guest_id) where user_id is null;
alter table public.results enable row level security;
revoke all on public.results from anon, authenticated;
grant select on public.results to authenticated;
drop policy if exists "read own results" on public.results;
create policy "read own results" on public.results for select to authenticated using ((select auth.uid()) = user_id);

grant all on public.games, public.results to service_role;

-- Optional clean-up of abandoned games, run by hand or on a schedule:
-- delete from public.games where updated_at < now() - interval '30 days';
