-- CODELAB 5: tabel missions + Row Level Security (RLS)
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Aman dijalankan ulang (idempotent).

create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  reward_points integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  created_at timestamptz not null default now()
);

alter table public.missions enable row level security;

grant select, insert, update, delete on public.missions to authenticated;

drop policy if exists "Users can read own missions" on public.missions;
create policy "Users can read own missions"
  on public.missions for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create own missions" on public.missions;
create policy "Users can create own missions"
  on public.missions for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own missions" on public.missions;
create policy "Users can update own missions"
  on public.missions for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own missions" on public.missions;
create policy "Users can delete own missions"
  on public.missions for delete
  to authenticated
  using (auth.uid() = user_id);
