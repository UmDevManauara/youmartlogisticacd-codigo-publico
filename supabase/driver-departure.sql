-- Apply after driver-workflow.sql and driver-local-routes.sql. No operational rows changed.
create table if not exists public.cd_motorista_saidas (
 id uuid primary key default gen_random_uuid(),
 ordem bigint generated always as identity unique,
 sessao_id uuid not null references public.cd_motorista_testes(id),
 solicitado_por uuid not null,
 motivo text not null check(length(trim(motivo)) between 5 and 1000),
 manifesto jsonb not null,
 status text not null default 'pendente' check(status in ('pendente','aprovado','recusado')),
 decidido_por uuid,
 decisao text,
 solicitado_em timestamptz not null default now(),
 decidido_em timestamptz
);
create index if not exists cd_motorista_saidas_sessao on public.cd_motorista_saidas(sessao_id,ordem desc);
alter table public.cd_motorista_saidas enable row level security;
revoke all on public.cd_motorista_saidas from public,anon,authenticated;
grant all on public.cd_motorista_saidas to service_role;
grant usage,select on sequence public.cd_motorista_saidas_ordem_seq to service_role;

create or replace function public.cd_motorista_manifesto(p_sessao uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 with items as (select jsonb_build_object(
  'id',o.id,'loja',o.local_nome,
  'pronta',o.etapa in ('estoque_pronto','coletado','transito','entregue','conferindo','abastecido'),
  'packs',coalesce(o.dados->'packs','[]'),
  'previstas',coalesce((select jsonb_agg(b->>'code' order by b->>'code')
    from jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b where b->>'status'='closed'),'[]'),
  'coletadas',to_jsonb(coalesce(c.coletadas,'{}'::text[]))
 ) as item from cd_operacoes o
 left join cd_motorista_cargas c on c.operacao_id=o.id
 where o.rota_local_sessao=p_sessao or (o.teste and o.teste_sessao=p_sessao)
 union all
 select jsonb_build_object('id',st->>'id','loja',st->>'name','pronta',false,'packs','[]'::jsonb,
 'previstas','[]'::jsonb,'coletadas','[]'::jsonb)
 from cd_motorista_testes s cross join lateral jsonb_array_elements(s.rota->'stops') st
 where s.id=p_sessao and not exists(select 1 from cd_operacoes o where
 (o.rota_local_sessao=p_sessao or (o.teste and o.teste_sessao=p_sessao))
 and exists(select 1 from jsonb_array_elements_text(coalesce(st->'vmLocationIds','[]')) v where v=o.local_id)))
 select coalesce(jsonb_agg(item order by item->>'id'),'[]') from items
$$;

create or replace function public.cd_motorista_saida_estado(p_sessao uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare m jsonb; r cd_motorista_saidas; faltas integer; total integer;
begin
 m:=cd_motorista_manifesto(p_sessao);
 select coalesce(sum(jsonb_array_length(x->'previstas')),0),
 coalesce(sum(greatest(0,jsonb_array_length(x->'previstas')-jsonb_array_length(x->'coletadas'))),0)
 into total,faltas from jsonb_array_elements(m) x;
 select * into r from cd_motorista_saidas where sessao_id=p_sessao and manifesto=m
 order by ordem desc limit 1;
 return jsonb_build_object('manifest',m,'expected',total,'missing',faltas,
 'complete',total>0 and faltas=0 and not exists(select 1 from jsonb_array_elements(m) x
   where not (x->>'pronta')::boolean or jsonb_array_length(x->'previstas')=0
   or exists(select 1 from jsonb_array_elements(x->'packs') p where coalesce((p->>'quantity')::numeric,0)>0)),
 'request',case when r.id is not null then to_jsonb(r)-'manifesto' else null end);
end $$;

create or replace function public.cd_motorista_solicitar_saida(p_sessao uuid,p_ator uuid,p_motivo text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes; e jsonb;
begin
 select * into s from cd_motorista_testes where id=p_sessao for update;
 if not found or not s.ativo or s.expira_em<now() or s.ator_id<>p_ator then raise exception 'Rota indisponível'; end if;
 if length(trim(p_motivo)) not between 5 and 1000 then raise exception 'Informe o motivo da saída incompleta'; end if;
 e:=cd_motorista_saida_estado(p_sessao);
 if (e->>'complete')::boolean then raise exception 'A coleta já está completa'; end if;
 if not exists(select 1 from jsonb_array_elements(e->'manifest') x where jsonb_array_length(x->'coletadas')>0) then raise exception 'Colete pelo menos uma caixa'; end if;
 if exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) then raise exception 'Trajeto já iniciado'; end if;
 if e#>>'{request,status}' in ('pendente','aprovado') then return e; end if;
 insert into cd_motorista_saidas(sessao_id,solicitado_por,motivo,manifesto)
 values(p_sessao,p_ator,trim(p_motivo),e->'manifest');
 return cd_motorista_saida_estado(p_sessao);
end $$;

create or replace function public.cd_motorista_decidir_saida(p_id uuid,p_gestor uuid,p_aprovar boolean,p_motivo text)
returns void language plpgsql security definer set search_path=public as $$
declare r cd_motorista_saidas; s cd_motorista_testes; sid uuid;
begin
 select sessao_id into sid from cd_motorista_saidas where id=p_id;
 select * into s from cd_motorista_testes where id=sid for update;
 if not found or not s.ativo or s.expira_em<now() then raise exception 'Rota indisponível'; end if;
 select * into r from cd_motorista_saidas where id=p_id for update;
 if r.status<>'pendente' then raise exception 'Solicitação já decidida'; end if;
 if r.manifesto<>cd_motorista_manifesto(r.sessao_id) then raise exception 'A coleta mudou. Solicite uma nova liberação'; end if;
 if length(trim(p_motivo)) not between 5 and 1000 then raise exception 'Informe o motivo da decisão'; end if;
 update cd_motorista_saidas set status=case when p_aprovar then 'aprovado' else 'recusado' end,
 decidido_por=p_gestor,decisao=trim(p_motivo),decidido_em=now() where id=p_id;
end $$;

-- Old clients using the original event RPC cannot bypass this gate.
create or replace function public.cd_motorista_iniciar_trajeto(p_sessao uuid,p_ator uuid,p_comando uuid,p_em timestamptz)
returns void language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes; c cd_motorista_cargas; e jsonb; n integer:=0;
begin
 select * into s from cd_motorista_testes where id=p_sessao for update;
 if not found or not s.ativo or s.expira_em<now() or s.ator_id<>p_ator then raise exception 'Rota indisponível'; end if;
 e:=cd_motorista_saida_estado(p_sessao);
 if not (e->>'complete')::boolean and coalesce(e#>>'{request,status}','')<>'aprovado' then
   raise exception 'Coleta incompleta. Aguarde aprovação em Gestão de Rotas';
 end if;
 for c in select * from cd_motorista_cargas where teste_sessao=p_sessao and cardinality(coletadas)>0 order by operacao_id loop
   n:=n+1;
   if c.saiu_em is null then
     perform cd_motorista_registrar(c.operacao_id,md5(p_comando::text||c.operacao_id::text)::uuid,
       p_ator,c.motorista_id,c.parada_id,c.rota_id,c.data_rota,'depart','',p_em,
       jsonb_build_object('reason',coalesce(e#>>'{request,motivo}',''),'approvalId',e#>>'{request,id}'));
   end if;
 end loop;
 if n=0 then raise exception 'Nenhuma caixa coletada'; end if;
end $$;
revoke all on function public.cd_motorista_iniciar_trajeto(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.cd_motorista_iniciar_trajeto(uuid,uuid,uuid,timestamptz) to service_role;

create or replace function public.cd_motorista_travar_saida()
returns trigger language plpgsql security definer set search_path=public as $$
declare sid uuid; e jsonb;
begin
 if new.teste_sessao is not null and (new.coletadas is distinct from old.coletadas or new.saiu_em is distinct from old.saiu_em) then
   perform 1 from cd_motorista_testes where id=new.teste_sessao for update;
 end if;
 if new.coletadas is distinct from old.coletadas and exists(
   select 1 from cd_motorista_cargas where teste_sessao=new.teste_sessao and saiu_em is not null
 ) then raise exception 'Coleta encerrada. O trajeto já foi iniciado'; end if;
 if new.saiu_em is not null and old.saiu_em is null then
   sid:=new.teste_sessao;
   if sid is null then raise exception 'Rota sem escopo de coleta; procure a gestão'; end if;
   perform 1 from cd_motorista_testes where id=sid and ativo and expira_em>now() for update;
   if not found then raise exception 'Rota indisponível'; end if;
   e:=cd_motorista_saida_estado(sid);
   if not (e->>'complete')::boolean and coalesce(e#>>'{request,status}','')<>'aprovado' then
     raise exception 'Coleta incompleta. Aguarde aprovação em Gestão de Rotas';
   end if;
   if not (e->>'complete')::boolean then
     new.pendencia:='Saída incompleta aprovada: '||(e#>>'{request,id}')||' · '||(e#>>'{request,motivo}');
   end if;
 end if;
 return new;
end $$;
drop trigger if exists cd_motorista_travar_saida on public.cd_motorista_cargas;
create trigger cd_motorista_travar_saida before update on public.cd_motorista_cargas
for each row execute function public.cd_motorista_travar_saida();

-- Do not add/remove operations after any truck departure.
create or replace function public.cd_motorista_travar_vinculo()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.rota_local_sessao is distinct from old.rota_local_sessao then
  perform 1 from cd_motorista_testes where id in (old.rota_local_sessao,new.rota_local_sessao) order by id for update;
  if exists(select 1 from cd_motorista_cargas where teste_sessao in (old.rota_local_sessao,new.rota_local_sessao) and saiu_em is not null) then
   raise exception 'Trajeto iniciado. Não é possível alterar as cargas da rota';
  end if;
 end if;
 return new;
end $$;
drop trigger if exists cd_motorista_travar_vinculo on public.cd_operacoes;
create trigger cd_motorista_travar_vinculo before update on public.cd_operacoes
for each row execute function public.cd_motorista_travar_vinculo();

revoke all on function public.cd_motorista_manifesto(uuid), public.cd_motorista_saida_estado(uuid),
 public.cd_motorista_solicitar_saida(uuid,uuid,text), public.cd_motorista_decidir_saida(uuid,uuid,boolean,text),
 public.cd_motorista_travar_saida(),public.cd_motorista_travar_vinculo() from public,anon,authenticated;
grant execute on function public.cd_motorista_manifesto(uuid),public.cd_motorista_saida_estado(uuid),
 public.cd_motorista_solicitar_saida(uuid,uuid,text),public.cd_motorista_decidir_saida(uuid,uuid,boolean,text) to service_role;

create or replace function public.cd_motorista_rotas_saidas()
returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'route',rota,'expiresAt',expira_em,
 'departure',cd_motorista_saida_estado(id)) order by criado_em desc),'[]')
 from cd_motorista_testes where ativo and expira_em>now() and rota->>'routeOnly'='true'
$$;
revoke all on function public.cd_motorista_rotas_saidas() from public,anon,authenticated;
grant execute on function public.cd_motorista_rotas_saidas() to service_role;
