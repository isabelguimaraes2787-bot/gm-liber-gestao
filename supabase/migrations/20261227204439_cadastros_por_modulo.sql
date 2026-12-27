begin;

lock table public.painel in share row exclusive mode;

create table equipe.imoveis (
  painel uuid references equipe.paineis(owner_id) on delete cascade,
  id text, ordem bigint not null, dados jsonb not null,
  nome text generated always as (dados->>'name') stored not null,
  ocupado boolean generated always as (dados->>'status' = 'occupied') stored not null,
  primary key (painel,id)
);
create table equipe.locacoes (
  painel uuid, imovel text, inquilino text, valor numeric, vencimento integer check (vencimento between 1 and 31),
  primary key (painel,imovel),
  foreign key (painel,imovel) references equipe.imoveis(painel,id) on delete cascade
);
create table equipe.cobrancas (
  painel uuid references equipe.paineis(owner_id) on delete cascade,
  competencia text check (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  referencia_imovel text, ordem bigint not null, dados jsonb not null,
  valor numeric check (valor >= 0), dia_vencimento integer check (dia_vencimento between 1 and 31),
  primary key (painel,competencia,referencia_imovel)
);
create table equipe.recebimentos (
  painel uuid, competencia text, referencia_imovel text,
  baixado boolean not null, valor numeric check (valor > 0), data_pagamento date, observacao text,
  primary key (painel,competencia,referencia_imovel),
  foreign key (painel,competencia,referencia_imovel)
    references equipe.cobrancas(painel,competencia,referencia_imovel) on delete cascade
);
create table equipe.iptu (
  painel uuid references equipe.paineis(owner_id) on delete cascade,
  grupo text check (grupo in ('iptu','iptuCompany')), cif text, ordem bigint not null, dados jsonb not null,
  inscricao text generated always as (dados->>'registration') stored,
  caminho text generated always as (dados->>'path') stored not null,
  primary key (painel,grupo,cif)
);
create table equipe.anexos_imoveis (
  painel uuid references equipe.paineis(owner_id) on delete cascade,
  vinculo text, id text, ordem bigint not null, dados jsonb not null,
  caminho text generated always as (dados->>'path') stored not null,
  primary key (painel,vinculo,id)
);
create table equipe.clientes_solares (
  painel uuid references equipe.paineis(owner_id) on delete cascade,
  id text, ordem bigint not null, dados jsonb not null,
  nome text generated always as (dados->>'name') stored not null,
  primary key (painel,id)
);
create table equipe.lancamentos_solares (
  painel uuid, categoria text check (categoria in ('months','meterPeriods')),
  competencia text check (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  cliente text, ordem bigint not null, dados jsonb not null,
  primary key (painel,categoria,competencia,cliente),
  foreign key (painel,cliente) references equipe.clientes_solares(painel,id) on delete cascade
);
create table equipe.veiculos (
  painel uuid references equipe.paineis(owner_id) on delete cascade,
  id text, ordem bigint not null, dados jsonb not null,
  placa text generated always as (dados->>'plate') stored not null,
  primary key (painel,id),
  unique (painel,placa)
);
create table equipe.exercicios_veiculos (
  painel uuid, veiculo text, exercicio integer check (exercicio between 2000 and 2099),
  pago boolean not null, licenciado boolean not null,
  primary key (painel,veiculo,exercicio),
  foreign key (painel,veiculo) references equipe.veiculos(painel,id) on delete cascade
);
create table equipe.registros_lembretes (
  painel uuid references equipe.paineis(owner_id) on delete cascade,
  chave text, dados jsonb not null, primary key (painel,chave)
);

alter table equipe.imoveis enable row level security;
alter table equipe.locacoes enable row level security;
alter table equipe.cobrancas enable row level security;
alter table equipe.recebimentos enable row level security;
alter table equipe.iptu enable row level security;
alter table equipe.anexos_imoveis enable row level security;
alter table equipe.clientes_solares enable row level security;
alter table equipe.lancamentos_solares enable row level security;
alter table equipe.veiculos enable row level security;
alter table equipe.exercicios_veiculos enable row level security;
alter table equipe.registros_lembretes enable row level security;

create function equipe.gravar_modulos(p_painel uuid,p_dados jsonb,p_anteriores jsonb)
returns void language plpgsql set search_path=''
as $$
begin
  if p_dados->'rentals' is distinct from p_anteriores->'rentals' then
    delete from equipe.imoveis where painel=p_painel;
    insert into equipe.imoveis (painel,id,ordem,dados)
    select p_painel,j.dados->>'id',j.ordem,j.dados
    from jsonb_array_elements(coalesce(p_dados->'rentals','[]')) with ordinality j(dados,ordem);
    insert into equipe.locacoes
    select painel,id,nullif(dados->>'tenant',''),nullif(dados->>'amount','')::numeric,nullif(dados->>'due','')::integer
    from equipe.imoveis where painel=p_painel and ocupado;
  end if;
  if p_dados->'ledger' is distinct from p_anteriores->'ledger' then
    delete from equipe.cobrancas where painel=p_painel;
    insert into equipe.cobrancas
    select p_painel,mes.competencia,j.dados->>'id',j.ordem,j.dados,
      nullif(j.dados->>'amount','')::numeric,nullif(j.dados->>'due','')::integer
    from jsonb_each(coalesce(p_dados->'ledger','{}')) mes(competencia,rows)
    cross join lateral jsonb_array_elements(mes.rows) with ordinality j(dados,ordem);
    insert into equipe.recebimentos
    select painel,competencia,referencia_imovel,(dados->>'received')::boolean,
      nullif(dados->>'paymentAmount','')::numeric,nullif(dados->>'paymentDate','')::date,nullif(dados->>'paymentNote','')
    from equipe.cobrancas where painel=p_painel and
      ((dados->>'received')::boolean or coalesce(dados->>'paymentAmount','') <> '' or
       coalesce(dados->>'paymentDate','') <> '' or coalesce(dados->>'paymentNote','') <> '');
  end if;
  if p_dados->'iptuDocuments' is distinct from p_anteriores->'iptuDocuments' then
    delete from equipe.iptu where painel=p_painel;
    insert into equipe.iptu (painel,grupo,cif,ordem,dados)
    select p_painel,grupo.nome,j.dados->>'cif',j.ordem,j.dados
    from jsonb_each(coalesce(p_dados->'iptuDocuments','{}')) grupo(nome,rows)
    cross join lateral jsonb_array_elements(grupo.rows) with ordinality j(dados,ordem);
  end if;
  if p_dados->'propertyAttachments' is distinct from p_anteriores->'propertyAttachments' then
    delete from equipe.anexos_imoveis where painel=p_painel;
    insert into equipe.anexos_imoveis (painel,vinculo,id,ordem,dados)
    select p_painel,grupo.vinculo,j.dados->>'id',j.ordem,j.dados
    from jsonb_each(coalesce(p_dados->'propertyAttachments','{}')) grupo(vinculo,rows)
    cross join lateral jsonb_array_elements(grupo.rows) with ordinality j(dados,ordem);
  end if;
  if p_dados->'solar' is distinct from p_anteriores->'solar' then
    delete from equipe.clientes_solares where painel=p_painel;
    insert into equipe.clientes_solares (painel,id,ordem,dados)
    select p_painel,j.dados->>'id',j.ordem,j.dados
    from jsonb_array_elements(coalesce(p_dados#>'{solar,clients}','[]')) with ordinality j(dados,ordem);
    insert into equipe.lancamentos_solares
    select p_painel,categoria.nome,mes.competencia,j.dados->>'id',j.ordem,j.dados
    from (values ('months'),('meterPeriods')) categoria(nome)
    cross join lateral jsonb_each(coalesce(p_dados->'solar'->categoria.nome,'{}')) mes(competencia,rows)
    cross join lateral jsonb_array_elements(mes.rows) with ordinality j(dados,ordem);
  end if;
  if p_dados->'vehicles' is distinct from p_anteriores->'vehicles' then
    delete from equipe.veiculos v where v.painel=p_painel and not exists (
      select 1 from jsonb_array_elements(coalesce(p_dados->'vehicles','[]')) j where j->>'id'=v.id
    );
    insert into equipe.veiculos (painel,id,ordem,dados)
    select p_painel,j.dados->>'id',j.ordem,j.dados
    from jsonb_array_elements(coalesce(p_dados->'vehicles','[]')) with ordinality j(dados,ordem)
    on conflict (painel,id) do update set ordem=excluded.ordem,dados=excluded.dados;
    update equipe.exercicios_veiculos e set
      pago=e.pago and not (coalesce(v.dados->>'paidYear','')='' and coalesce(j.dados->>'paidYear','')=e.exercicio::text),
      licenciado=e.licenciado and not (coalesce(v.dados->>'licensedYear','')='' and coalesce(j.dados->>'licensedYear','')=e.exercicio::text)
    from equipe.veiculos v
    cross join lateral jsonb_array_elements(coalesce(p_anteriores->'vehicles','[]')) j(dados)
    where v.painel=p_painel and j.dados->>'id'=v.id and e.painel=v.painel and e.veiculo=v.id;
    insert into equipe.exercicios_veiculos
    select v.painel,v.id,ano.numero::integer,
      coalesce(v.dados->>'paidYear'=ano.numero,false),coalesce(v.dados->>'licensedYear'=ano.numero,false)
    from equipe.veiculos v
    cross join lateral (select distinct ano from (values (v.dados->>'paidYear'),(v.dados->>'licensedYear')) anos(ano)
      where ano ~ '^20[0-9]{2}$') ano(numero)
    where v.painel=p_painel
    on conflict (painel,veiculo,exercicio) do update
      set pago=equipe.exercicios_veiculos.pago or excluded.pago,
          licenciado=equipe.exercicios_veiculos.licenciado or excluded.licenciado;
  end if;
  if p_dados->'reminderLog' is distinct from p_anteriores->'reminderLog' then
    delete from equipe.registros_lembretes where painel=p_painel;
    insert into equipe.registros_lembretes
    select p_painel,j.key,j.value from jsonb_each(coalesce(p_dados->'reminderLog','{}')) j;
  end if;
end
$$;
revoke all on function equipe.gravar_modulos(uuid,jsonb,jsonb) from public, anon, authenticated;

create function equipe.sincronizar_modulos()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  perform equipe.gravar_modulos(new.owner_id,new.state,case when tg_op='UPDATE' then old.state end);
  return new;
end
$$;
revoke all on function equipe.sincronizar_modulos() from public, anon, authenticated;
create trigger sincronizar_modulos after insert or update of state on public.painel
  for each row execute function equipe.sincronizar_modulos();

do $$
declare p record;
begin
  for p in select owner_id,state from public.painel loop
    perform equipe.gravar_modulos(p.owner_id,p.state,null);
  end loop;
end
$$;

create function equipe.dados_por_modulo(p_painel uuid,p_state jsonb)
returns jsonb language sql stable set search_path=''
as $$
  select p_state || jsonb_build_object(
    'rentals',coalesce((select jsonb_agg(dados order by ordem) from equipe.imoveis where painel=p_painel),'[]'),
    'ledger',coalesce((select jsonb_object_agg(mes,linhas) from (
      select mes,coalesce(jsonb_agg(c.dados || jsonb_build_object(
        'received',coalesce(r.baixado,false),'paymentAmount',coalesce(r.valor::text,''),
        'paymentDate',coalesce(r.data_pagamento::text,''),'paymentNote',coalesce(r.observacao,'')
      ) order by c.ordem) filter (where c.ordem is not null),'[]') as linhas
      from jsonb_object_keys(coalesce(p_state->'ledger','{}')) mes
      left join equipe.cobrancas c on c.painel=p_painel and c.competencia=mes
      left join equipe.recebimentos r using (painel,competencia,referencia_imovel)
      group by mes
    ) t),'{}'),
    'iptuDocuments',coalesce((select jsonb_object_agg(grupo,linhas) from (
      select grupo,jsonb_agg(dados order by ordem) as linhas from equipe.iptu where painel=p_painel group by grupo
    ) t),'{}'),
    'propertyAttachments',coalesce((select jsonb_object_agg(vinculo,linhas) from (
      select vinculo,jsonb_agg(dados order by ordem) as linhas from equipe.anexos_imoveis where painel=p_painel group by vinculo
    ) t),'{}'),
    'solar',jsonb_build_object(
      'clients',coalesce((select jsonb_agg(dados order by ordem) from equipe.clientes_solares where painel=p_painel),'[]'),
      'months',coalesce((select jsonb_object_agg(competencia,linhas) from (
        select competencia,jsonb_agg(dados order by ordem) as linhas from equipe.lancamentos_solares
        where painel=p_painel and categoria='months' group by competencia
      ) t),'{}'),
      'meterPeriods',coalesce((select jsonb_object_agg(competencia,linhas) from (
        select competencia,jsonb_agg(dados order by ordem) as linhas from equipe.lancamentos_solares
        where painel=p_painel and categoria='meterPeriods' group by competencia
      ) t),'{}')
    ),
    'vehicles',coalesce((select jsonb_agg(dados order by ordem) from equipe.veiculos where painel=p_painel),'[]'),
    'reminderLog',coalesce((select jsonb_object_agg(chave,dados) from equipe.registros_lembretes where painel=p_painel),'{}')
  );
$$;
revoke all on function equipe.dados_por_modulo(uuid,jsonb) from public, anon, authenticated;

create function public.carregar_painel()
returns table(state jsonb,revision integer)
language sql stable security definer set search_path=''
as $$
  select equipe.dados_por_modulo(p.owner_id,p.state),p.revision
  from public.painel p join public.contexto_painel() c using (owner_id)
  where c.perfil in ('admin','operador','leitura');
$$;
revoke all on function public.carregar_painel() from public, anon, authenticated;
grant execute on function public.carregar_painel() to authenticated;

create or replace function public.paineis_da_rotina()
returns table(owner_id uuid,revision integer,data jsonb)
language sql stable security definer set search_path=''
as $$
  select p.owner_id,p.revision,jsonb_build_object('rentals',d.state->'rentals',
    'ledger',d.state->'ledger','reminderLog',d.state->'reminderLog')
  from public.painel p cross join lateral (select equipe.dados_por_modulo(p.owner_id,p.state) as state) d
  order by p.owner_id;
$$;

commit;
