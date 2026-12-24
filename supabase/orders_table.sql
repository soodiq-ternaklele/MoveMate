-- MoveMate: Tabel pesanan cloud agar pesanan dari HP User langsung tampil di Panel Admin Laptop
-- Jalankan seluruh isi file ini di Supabase Dashboard -> SQL Editor -> New query -> Run.

create table if not exists public.orders (
  id text primary key,
  user_email text not null,
  customer_name text,
  pickup text not null,
  destination text not null,
  route text,
  vehicle text not null,
  items text,
  schedule text not null,
  date text,
  total numeric not null default 0,
  payment text not null default 'Transfer',
  status text not null default 'Menunggu Verifikasi',
  payment_status text not null default 'pending',
  transfer_proof jsonb,
  rejection_reason text,
  verified_at timestamptz,
  customer_push_token text,
  rating integer,
  review text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_user_email_idx on public.orders (lower(user_email));

alter table public.orders enable row level security;

grant select, insert, update on public.orders to anon, authenticated;

drop policy if exists "MoveMate orders read" on public.orders;
create policy "MoveMate orders read"
  on public.orders for select
  to anon, authenticated
  using (true);

drop policy if exists "MoveMate orders insert" on public.orders;
create policy "MoveMate orders insert"
  on public.orders for insert
  to anon, authenticated
  with check (true);

drop policy if exists "MoveMate orders update" on public.orders;
create policy "MoveMate orders update"
  on public.orders for update
  to anon, authenticated
  using (true)
  with check (true);

-- Aktifkan Realtime agar perubahan status dari Laptop Admin langsung mendorong notifikasi ke HP User.
do $$
begin
  alter publication supabase_realtime add table public.orders;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
