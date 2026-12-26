begin;

create table public.painel (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{"tasks":[],"rentals":[],"ledger":{}}'::jsonb,
  revision integer not null default 0 check (revision >= 0),
  constraint state_is_object check (jsonb_typeof(state) = 'object')
);

alter table public.painel enable row level security;
revoke all on public.painel from public, anon, authenticated;
grant select, update (state, revision) on public.painel to authenticated;

create policy "Ler o próprio painel" on public.painel
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Atualizar o próprio painel" on public.painel
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('painel-privado', 'painel-privado', false, 20971520,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

create policy "Ler os próprios arquivos" on storage.objects for select to authenticated
  using (bucket_id = 'painel-privado'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and exists (select 1 from public.painel where owner_id = (select auth.uid())));
create policy "Gravar os próprios arquivos" on storage.objects for insert to authenticated
  with check (bucket_id = 'painel-privado'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and exists (select 1 from public.painel where owner_id = (select auth.uid())));
create policy "Apagar os próprios arquivos" on storage.objects for delete to authenticated
  using (bucket_id = 'painel-privado'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and exists (select 1 from public.painel where owner_id = (select auth.uid())));

commit;

