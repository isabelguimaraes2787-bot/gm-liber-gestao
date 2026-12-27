begin;

alter table equipe.membros enable row level security;
alter table equipe.membros drop constraint if exists membros_check;

create or replace function public.editar_membro_painel(p_user uuid,p_perfil text,p_ativo boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_actor uuid := (select auth.uid());
begin
  if p_perfil is null or p_perfil not in ('admin','operador','leitura') or p_ativo is null then
    raise exception 'Perfil ou status inválido.';
  end if;

  select m.owner_id into v_owner from equipe.membros m where m.user_id=v_actor and m.ativo and m.perfil='admin';
  if v_owner is null then raise exception 'Acesso administrativo necessário.' using errcode='42501'; end if;
  perform 1 from equipe.paineis p where p.owner_id=v_owner for update;
  if equipe.perfil_no(v_owner::text) is distinct from 'admin' then
    raise exception 'Acesso administrativo necessário.' using errcode='42501';
  end if;

  if not exists (select 1 from equipe.membros m where m.owner_id=v_owner and m.user_id=p_user) then
    raise exception 'Membro indisponível para edição.' using errcode='42501';
  end if;
  if p_user=v_actor then
    raise exception 'Peça a outro administrador para alterar seu próprio acesso.' using errcode='42501';
  end if;
  if (p_perfil <> 'admin' or not p_ativo) and not exists (
    select 1 from equipe.membros m
    where m.owner_id=v_owner and m.user_id<>p_user and m.perfil='admin' and m.ativo
  ) then
    raise exception 'Mantenha ao menos um administrador ativo.' using errcode='23514';
  end if;

  update equipe.membros m set perfil=p_perfil,ativo=p_ativo
  where m.user_id=p_user and m.owner_id=v_owner;
end;
$$;

create or replace function public.vincular_equipe(p_owner uuid,p_user uuid,p_perfil text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_perfil is null or p_perfil not in ('admin','operador','leitura') then raise exception 'Perfil inválido.'; end if;
  insert into equipe.membros (user_id,owner_id,perfil) values (p_user,p_owner,p_perfil)
    on conflict (user_id) do nothing;
  if not found then raise exception 'O usuário já está vinculado a um painel.' using errcode='23505'; end if;
end;
$$;

create function public.email_redefinicao_membro(p_user uuid)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare v_email text;
begin
  select u.email into v_email
  from public.contexto_painel() c
  join equipe.membros m on m.owner_id=c.owner_id
  join auth.users u on u.id=m.user_id
  where c.perfil='admin' and m.user_id=p_user and m.ativo and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'A conta precisa estar ativa e com e-mail confirmado.' using errcode='42501'; end if;
  return v_email;
end;
$$;

revoke all on function public.email_redefinicao_membro(uuid) from public, anon, authenticated;
grant execute on function public.email_redefinicao_membro(uuid) to authenticated;

commit;
