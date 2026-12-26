begin;

create schema if not exists equipe;

create table equipe.paineis (
  owner_id uuid primary key references public.painel(owner_id) on delete cascade,
  limite_bytes bigint check (limite_bytes > 0),
  html_importado_em timestamptz
);

create table equipe.membros (
  user_id uuid primary key references auth.users(id) on delete cascade,
  owner_id uuid not null references equipe.paineis(owner_id) on delete cascade,
  perfil text not null check (perfil in ('admin','operador','leitura')),
  ativo boolean not null default true,
  check (user_id <> owner_id or (perfil = 'admin' and ativo))
);

alter table equipe.paineis enable row level security;
alter table equipe.membros enable row level security;
create index membros_por_painel on equipe.membros(owner_id);

insert into equipe.paineis (owner_id, html_importado_em)
select owner_id, case
  when jsonb_array_length(coalesce(state #> '{iptuDocuments,iptu}','[]')) +
       jsonb_array_length(coalesce(state #> '{iptuDocuments,iptuCompany}','[]')) > 0
       and jsonb_array_length(coalesce(state -> 'rentals','[]')) > 0 then now()
end
from public.painel;

insert into equipe.membros (user_id,owner_id,perfil)
select owner_id,owner_id,'admin' from equipe.paineis;

create function equipe.registrar_titular()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into equipe.paineis (owner_id) values (new.owner_id);
  insert into equipe.membros (user_id,owner_id,perfil) values (new.owner_id,new.owner_id,'admin');
  return new;
end;
$$;
create trigger cadastrar_titular after insert on public.painel
  for each row execute function equipe.registrar_titular();

create function equipe.perfil_no(p_owner text)
returns text language sql stable security definer set search_path = ''
as $$
  select perfil from equipe.membros
  where user_id = (select auth.uid()) and ativo and owner_id::text = p_owner;
$$;
revoke all on function equipe.perfil_no(text) from public;
grant usage on schema equipe to authenticated;
grant execute on function equipe.perfil_no(text) to authenticated;

alter policy "Ler o próprio painel" on public.painel
  to authenticated using (equipe.perfil_no(owner_id::text) is not null);
alter policy "Atualizar o próprio painel" on public.painel
  to authenticated using (equipe.perfil_no(owner_id::text) in ('admin','operador'))
  with check (equipe.perfil_no(owner_id::text) in ('admin','operador'));

create function equipe.proteger_metadados()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.revision <> old.revision + 1 then
    raise exception 'Revisão inválida do painel.' using errcode = '40001';
  end if;
  if equipe.perfil_no(old.owner_id::text) = 'operador' then
    new.state := old.state || coalesce((
      select jsonb_object_agg(key,value) from jsonb_each(new.state)
      where key in ('tasks','rentals','ledger','vehicles','solar','iptuAliases','iptuMatriculas',
                    'propertyAttachments','propertyHasFiles','reminderLog')
    ),'{}'::jsonb);
  end if;
  return new;
end;
$$;
create trigger proteger_metadados before update on public.painel
  for each row execute function equipe.proteger_metadados();

alter policy "Ler os próprios arquivos" on storage.objects
  to authenticated using (
    bucket_id = 'painel-privado' and equipe.perfil_no((storage.foldername(name))[1]) is not null
  );
alter policy "Gravar os próprios arquivos" on storage.objects
  to authenticated with check (
    bucket_id = 'painel-privado' and (
      equipe.perfil_no((storage.foldername(name))[1]) = 'admin' or (
        equipe.perfil_no((storage.foldername(name))[1]) = 'operador' and (storage.foldername(name))[2] = 'imoveis'
      )
    )
  );
alter policy "Apagar os próprios arquivos" on storage.objects
  to authenticated using (
    bucket_id = 'painel-privado' and equipe.perfil_no((storage.foldername(name))[1]) = 'admin'
  );

alter policy "Ler a própria rotina de lembretes" on public.rotina_lembretes
  to authenticated using (equipe.perfil_no(owner_id::text) = 'admin');

create function public.contexto_painel()
returns table(owner_id uuid, perfil text, importacao_inicial boolean)
language sql stable security definer set search_path = ''
as $$
  select m.owner_id,m.perfil,(m.perfil = 'admin' and p.html_importado_em is null)
  from equipe.membros m join equipe.paineis p on p.owner_id=m.owner_id
  where m.user_id = (select auth.uid()) and m.ativo;
$$;

create function public.administracao_painel()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select c.owner_id into v_owner from public.contexto_painel() c where c.perfil = 'admin';
  if v_owner is null then raise exception 'Acesso administrativo necessário.' using errcode='42501'; end if;
  return jsonb_build_object(
    'membros',coalesce((
      select jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,'perfil',m.perfil,
        'ativo',m.ativo,'titular',m.user_id=m.owner_id) order by (m.user_id=m.owner_id) desc,u.email)
      from equipe.membros m join auth.users u on u.id=m.user_id where m.owner_id=v_owner
    ),'[]'::jsonb),
    'armazenamento',(
      select jsonb_build_object('bytes',coalesce(sum(case
        when metadata->>'size' ~ '^[0-9]+$' then (metadata->>'size')::bigint else 0 end),0),'arquivos',count(*))
      from storage.objects where bucket_id='painel-privado' and split_part(name,'/',1)=v_owner::text
    ),
    'limite_bytes',(select limite_bytes from equipe.paineis where owner_id=v_owner),
    'rotina',(select to_jsonb(r) - 'owner_id' from public.rotina_lembretes r where r.owner_id=v_owner)
  );
end;
$$;

create function public.configurar_limite(p_bytes bigint)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update equipe.paineis p set limite_bytes=p_bytes
  where p.owner_id in (select c.owner_id from public.contexto_painel() c where c.perfil='admin');
  if not found then raise exception 'Acesso administrativo necessário.' using errcode='42501'; end if;
end;
$$;

create function public.editar_membro_painel(p_user uuid,p_perfil text,p_ativo boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_perfil not in ('operador','leitura') then raise exception 'Perfil inválido.'; end if;
  update equipe.membros m set perfil=p_perfil,ativo=p_ativo
  where m.user_id=p_user and m.user_id<>m.owner_id and m.user_id<>(select auth.uid()) and m.perfil<>'admin'
    and m.owner_id in (select c.owner_id from public.contexto_painel() c where c.perfil='admin');
  if not found then raise exception 'Membro indisponível para edição.' using errcode='42501'; end if;
end;
$$;

create function public.vincular_equipe(p_owner uuid,p_user uuid,p_perfil text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_perfil not in ('operador','leitura') then raise exception 'Perfil inválido.'; end if;
  insert into equipe.membros (user_id,owner_id,perfil) values (p_user,p_owner,p_perfil)
    on conflict (user_id) do nothing;
  if not found then raise exception 'O usuário já está vinculado a um painel.' using errcode='23505'; end if;
end;
$$;

create function public.usuario_por_email(p_email text)
returns uuid language sql stable security definer set search_path = ''
as $$
  select id from auth.users where lower(email)=lower(trim(p_email)) and is_sso_user=false and email_confirmed_at is not null;
$$;

create function public.salvar_importacao_inicial(p_revisao integer,p_state jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  nova_revisao integer;
begin
  select c.owner_id into v_owner from public.contexto_painel() c where c.perfil = 'admin' and c.importacao_inicial;
  if v_owner is null then raise exception 'A importação inicial já foi concluída ou não está disponível.' using errcode='42501'; end if;

  update equipe.paineis set html_importado_em=now() where owner_id=v_owner and html_importado_em is null;
  if not found then raise exception 'A importação inicial já foi concluída.' using errcode='42501'; end if;

  update public.painel set state=p_state, revision=p_revisao+1
  where owner_id=v_owner and revision=p_revisao returning revision into nova_revisao;
  if not found then raise exception 'O painel mudou durante a importação. Recarregue e tente de novo.' using errcode='40001'; end if;
  return nova_revisao;
end;
$$;

revoke all on function public.contexto_painel(), public.administracao_painel(),
  public.configurar_limite(bigint), public.editar_membro_painel(uuid,text,boolean),
  public.salvar_importacao_inicial(integer,jsonb), public.vincular_equipe(uuid,uuid,text),
  public.usuario_por_email(text) from public, anon, authenticated;

grant execute on function public.contexto_painel(), public.administracao_painel(),
  public.configurar_limite(bigint), public.editar_membro_painel(uuid,text,boolean),
  public.salvar_importacao_inicial(integer,jsonb) to authenticated;

grant execute on function public.vincular_equipe(uuid,uuid,text), public.usuario_por_email(text) to service_role;

commit;
