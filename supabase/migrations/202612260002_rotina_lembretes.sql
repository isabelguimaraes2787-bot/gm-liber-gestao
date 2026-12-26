begin;

create table public.rotina_lembretes (
  owner_id uuid primary key references public.painel(owner_id) on delete cascade,
  dia date not null,
  revisao integer not null check (revisao >= 0),
  prontos integer not null check (prontos >= 0),
  revisar integer not null check (revisar >= 0),
  executado_em timestamptz not null default now()
);

alter table public.rotina_lembretes enable row level security;
revoke all on public.rotina_lembretes from public, anon, authenticated;
grant select on public.rotina_lembretes to authenticated;

create policy "Ler a própria rotina de lembretes" on public.rotina_lembretes
  for select to authenticated using ((select auth.uid()) = owner_id);

create function public.paineis_da_rotina()
returns table (owner_id uuid, revision integer, data jsonb)
language sql stable security definer set search_path = ''
as $$
  select p.owner_id, p.revision, jsonb_build_object(
    'rentals', p.state -> 'rentals',
    'ledger', p.state -> 'ledger',
    'reminderLog', p.state -> 'reminderLog'
  )
  from public.painel as p
  order by p.owner_id;
$$;

create function public.registrar_rotina_lembretes(
  p_owner uuid, p_revision integer, p_day date, p_ready integer, p_review integer
)
returns boolean
language sql volatile security definer set search_path = ''
as $$
  with panel as (
    select p.owner_id from public.painel as p
    where p.owner_id = p_owner and p.revision = p_revision
    for share
  ), recorded as (
    insert into public.rotina_lembretes as r (owner_id, dia, revisao, prontos, revisar)
    select panel.owner_id, p_day, p_revision, p_ready, p_review from panel
    on conflict (owner_id) do update
      set dia = excluded.dia, revisao = excluded.revisao,
          prontos = excluded.prontos, revisar = excluded.revisar, executado_em = now()
      where (r.dia, r.revisao) <= (excluded.dia, excluded.revisao)
    returning 1
  )
  select exists(select 1 from recorded);
$$;

revoke all on function public.paineis_da_rotina() from public, anon, authenticated;
revoke all on function public.registrar_rotina_lembretes(uuid, integer, date, integer, integer) from public, anon, authenticated;
grant execute on function public.paineis_da_rotina() to service_role;
grant execute on function public.registrar_rotina_lembretes(uuid, integer, date, integer, integer) to service_role;

commit;
