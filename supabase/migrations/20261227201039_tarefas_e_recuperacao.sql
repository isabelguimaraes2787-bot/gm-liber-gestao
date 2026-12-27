begin;

create table public.tarefas (
  owner_id uuid not null references equipe.paineis(owner_id) on delete cascade,
  id text not null check (id ~ '^[a-zA-Z0-9-]{1,120}$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  priority text not null check (priority in ('urgent','less-urgent','normal')),
  date date check (date between date '1900-01-01' and date '9999-12-31'),
  time time(0) check (time is null or (date is not null and time < time '24:00:00' and extract(second from time)=0)),
  notes text not null default '' check (length(notes) <= 1000),
  done boolean not null default false,
  archived boolean not null default false,
  revision integer not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz default now(),
  completed_at timestamptz,
  primary key (owner_id,id)
);

alter table public.tarefas enable row level security;
revoke all on public.tarefas from public, anon, authenticated;
grant select on public.tarefas to authenticated;
grant insert (owner_id,id,name,priority,date,time,notes,done) on public.tarefas to authenticated;
grant update (name,priority,date,time,notes,done,archived) on public.tarefas to authenticated;

create policy tarefas_consultar on public.tarefas for select to authenticated
  using (equipe.perfil_no(owner_id::text) is not null);
create policy tarefas_criar on public.tarefas for insert to authenticated
  with check (equipe.perfil_no(owner_id::text) in ('admin','operador'));
create policy tarefas_editar on public.tarefas for update to authenticated
  using (equipe.perfil_no(owner_id::text) in ('admin','operador') and not archived)
  with check (equipe.perfil_no(owner_id::text) in ('admin','operador'));

create function equipe.versionar_tarefa()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.revision := old.revision + 1;
    if new.done is distinct from old.done then
      new.completed_at := case when new.done then now() end;
    end if;
  elsif new.done and new.created_at is not null then
    new.completed_at := now();
  end if;
  return new;
end
$$;
create trigger versionar_tarefa before insert or update on public.tarefas
  for each row execute function equipe.versionar_tarefa();

create function equipe.inserir_tarefas_legadas(p_owner uuid,p_tarefas jsonb)
returns integer language plpgsql set search_path = ''
as $$
declare v_inseridas integer;
begin
  insert into public.tarefas (owner_id,id,name,priority,date,time,notes,done,created_by,created_at)
  select p_owner,t.id,t.name,t.priority,nullif(t.date,'')::date,nullif(t.time,'')::time,
    coalesce(t.notes,''),t.done,null,null
  from jsonb_to_recordset(p_tarefas) as t(id text,name text,priority text,date text,time text,notes text,done boolean)
  on conflict (owner_id,id) do nothing;
  get diagnostics v_inseridas = row_count;
  return v_inseridas;
end
$$;
revoke all on function equipe.inserir_tarefas_legadas(uuid,jsonb) from public, anon, authenticated;

do $$
declare v_painel record;
begin
  for v_painel in select owner_id,state from public.painel loop
    perform equipe.inserir_tarefas_legadas(v_painel.owner_id,coalesce(v_painel.state->'tasks','[]'::jsonb));
  end loop;
end
$$;

create table equipe.recuperacoes (
  id bigint generated always as identity primary key,
  owner_id uuid not null references equipe.paineis(owner_id) on delete cascade,
  usuario uuid references auth.users(id) on delete set null,
  origem text not null check (origem in ('html','json')),
  executada_em timestamptz not null default now(),
  revisao_anterior integer not null,
  tarefas_inseridas integer not null,
  resumo jsonb not null
);
alter table equipe.recuperacoes enable row level security;

create function public.recuperar_painel(p_revisao integer,p_state jsonb,p_tarefas jsonb,p_origem text,p_resumo jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_revisao integer;
  v_inseridas integer;
begin
  select c.owner_id into v_owner from public.contexto_painel() c where c.perfil='admin';
  if v_owner is null then
    raise exception 'Somente administradores podem recuperar um backup.' using errcode='42501';
  end if;
  update public.painel set state = p_state || jsonb_build_object('tasks',coalesce(state->'tasks','[]'::jsonb)), revision = revision + 1
  where owner_id=v_owner and revision=p_revisao returning revision into v_revisao;
  if not found then
    raise exception 'O painel mudou durante a recuperação. Atualize a página e refaça a conferência.' using errcode='40001';
  end if;
  v_inseridas := equipe.inserir_tarefas_legadas(v_owner,p_tarefas);
  insert into equipe.recuperacoes (owner_id,usuario,origem,revisao_anterior,tarefas_inseridas,resumo)
  values (v_owner,auth.uid(),p_origem,p_revisao,v_inseridas,p_resumo);
  return jsonb_build_object('revision',v_revisao,'insertedTasks',v_inseridas);
end
$$;
revoke all on function public.recuperar_painel(integer,jsonb,jsonb,text,jsonb) from public, anon, authenticated;
grant execute on function public.recuperar_painel(integer,jsonb,jsonb,text,jsonb) to authenticated;

commit;
