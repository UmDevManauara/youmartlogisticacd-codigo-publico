-- Collect-first workflow and audited manager approval. Apply atomically before deploying PWA/backend.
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

-- Driver evidence belongs to Logistica; IDs for drivers/stops belong to Geral.
create table if not exists public.cd_motorista_cargas (
  operacao_id uuid primary key references public.cd_operacoes(id),
  motorista_id uuid not null,
  usuario_id uuid not null,
  parada_id uuid not null,
  rota_id uuid not null,
  data_rota date not null,
  previstas text[] not null,
  coletadas text[] not null default '{}',
  entregues text[] not null default '{}',
  saiu_em timestamptz,
  chegou_em timestamptz,
  entregue_em timestamptz,
  pendencia text,
  gps jsonb,
  geral_pendente boolean not null default false,
  atualizado_em timestamptz not null default now()
);
create table if not exists public.cd_motorista_eventos (
  id uuid primary key,
  operacao_id uuid not null references public.cd_motorista_cargas(operacao_id),
  ator uuid not null,
  acao text not null,
  payload jsonb not null,
  ocorrido_em timestamptz not null,
  criado_em timestamptz not null default now()
);
alter table public.cd_motorista_cargas enable row level security;
alter table public.cd_motorista_eventos enable row level security;
revoke all on public.cd_motorista_cargas, public.cd_motorista_eventos from anon, authenticated;
grant all on public.cd_motorista_cargas, public.cd_motorista_eventos to service_role;

create or replace function public.cd_motorista_registrar(
 p_op uuid, p_event uuid, p_actor uuid, p_driver uuid, p_stop uuid, p_route uuid,
 p_date date, p_action text, p_code text, p_at timestamptz, p_details jsonb
) returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes; c cd_motorista_cargas; e cd_motorista_eventos;
 payload jsonb; expected text[]; next_stage text; scope_id uuid;
begin
 select coalesce(rota_local_sessao,teste_sessao) into scope_id from cd_operacoes where id=p_op;
 if scope_id is not null then perform 1 from cd_motorista_testes where id=scope_id for update; end if;
 select * into o from cd_operacoes where id=p_op for update;
 if not found then raise exception 'Carga não encontrada'; end if;
 if coalesce(o.rota_local_sessao,o.teste_sessao) is distinct from scope_id then raise exception 'A rota foi alterada. Atualize antes de continuar'; end if;
 payload:=jsonb_build_object('op',p_op,'driver',p_driver,'stop',p_stop,'route',p_route,'date',p_date,'action',p_action,'code',p_code,'at',p_at,'details',p_details);
 select * into e from cd_motorista_eventos where id=p_event;
 if found then
   if e.ator<>p_actor or e.payload<>payload then raise exception 'Identificador de evento já utilizado'; end if;
   return (select to_jsonb(x) from cd_motorista_cargas x where operacao_id=p_op);
 end if;
 if p_at>now()+interval '2 minutes' or p_at<now()-interval '14 days' then raise exception 'Horário do registro inválido'; end if;
 if o.rota_local_sessao is not null then
   if not exists(select 1 from cd_motorista_testes s where s.id=o.rota_local_sessao and s.ativo and s.rota->>'date'=p_date::text and s.rota#>>'{driver,id}'=p_driver::text and s.rota#>>'{stops,0,id}'=p_stop::text) then raise exception 'Carga de outra rota local'; end if;
 elsif o.data_rota<>p_date then raise exception 'Caixa de outra data'; end if;
 if o.etapa not in ('estoque_pronto','coletado','transito','entregue') then raise exception 'Aguarde a separação ficar pronta'; end if;
 select coalesce(array_agg(b->>'code' order by b->>'code'),'{}') into expected
 from jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b where b->>'status'='closed';
 if cardinality(expected)=0 then raise exception 'Carga sem caixas etiquetadas; gestão precisa revisar os volumes'; end if;
 if exists(select 1 from jsonb_array_elements(coalesce(o.dados->'packs','[]')) p where coalesce((p->>'quantity')::numeric,0)>0) then
   raise exception 'Carga contém packs sem etiqueta de caixa; gestão precisa acondicionar e etiquetar os volumes antes do PWA';
 end if;
 select * into c from cd_motorista_cargas where operacao_id=p_op for update;
 if not found then
   if p_action<>'load' or o.etapa not in ('estoque_pronto','coletado') then raise exception 'Registre a primeira caixa no CD'; end if;
   insert into cd_motorista_cargas(operacao_id,motorista_id,usuario_id,parada_id,rota_id,data_rota,previstas,teste_sessao)
   values(p_op,p_driver,p_actor,p_stop,p_route,p_date,expected,coalesce(o.rota_local_sessao,o.teste_sessao)) returning * into c;
 end if;
 if c.motorista_id<>p_driver or c.usuario_id<>p_actor or c.parada_id<>p_stop or c.rota_id<>p_route then
   raise exception 'Carga vinculada a outro caminhão ou parada; solicite transferência à gestão';
 end if;
 if c.previstas<>expected then raise exception 'Etiquetas alteradas após iniciar a coleta; gestão precisa revisar'; end if;
 if c.entregue_em is not null then raise exception 'Entrega já concluída'; end if;
 next_stage:=o.etapa;
 if p_action='load' then
   if c.saiu_em is not null then raise exception 'Coleta encerrada'; end if;
   if not(p_code=any(c.previstas)) then raise exception 'CAIXA NÃO É DESTE CAMINHÃO'; end if;
   if not(p_code=any(c.coletadas)) then c.coletadas:=array_append(c.coletadas,p_code); end if;
   next_stage:='coletado';
 elsif p_action='depart' then
   if cardinality(c.coletadas)=0 then raise exception 'Nenhuma caixa coletada'; end if;
   if c.saiu_em is not null then raise exception 'Trajeto já iniciado'; end if;
   if cardinality(c.coletadas)<>cardinality(c.previstas) and length(trim(coalesce(p_details->>'reason','')))<5 then raise exception 'Informe o motivo das caixas faltantes'; end if;
   c.pendencia:=nullif(p_details->>'reason',''); c.saiu_em:=p_at; next_stage:='transito';
 elsif p_action='arrival' then
   if c.saiu_em is null or p_at<c.saiu_em then raise exception 'Inicie o trajeto antes da chegada'; end if;
   c.chegou_em:=coalesce(c.chegou_em,p_at); c.geral_pendente:=true;
 elsif p_action='unload' then
   if c.chegou_em is null then raise exception 'Registre a chegada na loja'; end if;
   if not(p_code=any(c.coletadas)) then raise exception 'Caixa não foi coletada neste caminhão'; end if;
   if not(p_code=any(c.entregues)) then c.entregues:=array_append(c.entregues,p_code); end if;
 elsif p_action='deliver' then
   if c.chegou_em is null or p_at<c.chegou_em then raise exception 'Registre a chegada antes da entrega'; end if;
   if cardinality(c.entregues)<>cardinality(c.coletadas) then raise exception 'Leia todas as caixas descarregadas'; end if;
   c.gps:=p_details;
   if cardinality(c.entregues)<>cardinality(c.previstas) then
     c.pendencia:=coalesce(c.pendencia,'Entrega parcial: caixas faltantes no CD');
   end if;
   -- A saída parcial já foi autorizada; finaliza o que de fato foi transportado.
   c.entregue_em:=p_at; c.geral_pendente:=true; next_stage:='entregue';
 else raise exception 'Ação inválida'; end if;
 update cd_motorista_cargas set coletadas=c.coletadas,entregues=c.entregues,saiu_em=c.saiu_em,chegou_em=c.chegou_em,
   entregue_em=c.entregue_em,pendencia=c.pendencia,gps=c.gps,geral_pendente=c.geral_pendente,atualizado_em=now()
 where operacao_id=p_op returning * into c;
 update cd_operacoes set etapa=next_stage,revisao=revisao+1,atualizado_em=now() where id=p_op;
 insert into cd_motorista_eventos(id,operacao_id,ator,acao,payload,ocorrido_em) values(p_event,p_op,p_actor,p_action,payload,p_at);
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_actor,'motorista-'||p_action,jsonb_build_object('comando',p_event,'caixa',p_code,'pendencia',c.pendencia,'gps',c.gps,'motivo',coalesce(p_details->>'reason',c.pendencia)));
 return to_jsonb(c);
end $$;
revoke all on function public.cd_motorista_registrar(uuid,uuid,uuid,uuid,uuid,uuid,date,text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.cd_motorista_registrar(uuid,uuid,uuid,uuid,uuid,uuid,date,text,text,timestamptz,jsonb) to service_role;

-- Real VM separation operations, with only transport/route isolated from Geral.
alter table public.cd_operacoes add column if not exists rota_local_sessao uuid references public.cd_motorista_testes(id);

create or replace function public.cd_motorista_criar_rota_local(p_gestor uuid,p_hash text,p_nome text,p_data date,p_motorista jsonb,p_local jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid();stop uuid:=gen_random_uuid();r jsonb;
begin
 if p_local->>'id'<>'c2deb727-6a55-45f5-a295-30099bb82c1a' or jsonb_array_length(coalesce(p_local->'vmLocationIds','[]'))=0 then raise exception 'Selecione Youmart CD com vínculo VM válido'; end if;
 if length(trim(p_nome))<2 or length(p_nome)>100 or length(p_hash)<>64 then raise exception 'Cadastro inválido'; end if;
 if p_data<(now() at time zone 'America/Manaus')::date-14 or p_data>(now() at time zone 'America/Manaus')::date+90 then raise exception 'Dia da rota inválido'; end if;
 perform pg_advisory_xact_lock(hashtext('local-route-'||p_data::text||'-'||(p_motorista->>'userId')));
 if exists(select 1 from cd_motorista_testes where ativo and rota->>'routeOnly'='true' and rota->>'date'=p_data::text and rota->>'sourceDriverUserId'=p_motorista->>'userId' and rota#>>'{stops,0,status}'<>'concluida') then raise exception 'Este motorista já possui uma rota local em andamento neste dia'; end if;
 r:=jsonb_build_object('date',p_data,'testSessionId',s,'testMode',true,'routeOnly',true,'title',trim(p_nome),'sourceDriverUserId',p_motorista->>'userId',
 'driver',jsonb_build_object('id',driver,'userId',actor,'name',p_motorista->>'name','plate',p_motorista->>'plate'),
 'stops',jsonb_build_array(jsonb_build_object('id',stop,'routeId',s,'storeUuid',p_local->>'id','storeId',p_local->>'storeId','name',p_local->>'name','address',p_local->>'address',
 'latitude',p_local->'latitude','longitude',p_local->'longitude','status','pendente','checkin',null,'checkout',null,'vmLocationIds',p_local->'vmLocationIds')));
 insert into cd_motorista_testes(id,token_hash,gestor_id,ator_id,rota,expira_em) values(s,p_hash,p_gestor,actor,r,greatest(now()+interval '7 days',(p_data+7)::timestamptz));
 return jsonb_build_object('sessionId',s,'route',r);
end $$;
revoke all on function public.cd_motorista_criar_rota_local(uuid,text,text,date,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.cd_motorista_criar_rota_local(uuid,text,text,date,jsonb,jsonb) to service_role;

create or replace function public.cd_motorista_vincular_rota_local(p_op uuid,p_sessao uuid,p_gestor uuid,p_revisao integer)
returns void language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;s cd_motorista_testes; origem uuid;
begin
 select rota_local_sessao into origem from cd_operacoes where id=p_op;
 perform 1 from cd_motorista_testes where id in (origem,p_sessao) order by id for update;
 select * into o from cd_operacoes where id=p_op for update;
 if not found or o.teste then raise exception 'Selecione uma separação real'; end if;
 if o.rota_local_sessao is distinct from origem then raise exception 'A rota foi alterada. Atualize antes de vincular'; end if;
 if o.revisao<>p_revisao then raise exception 'A separação foi atualizada. Atualize antes de vincular'; end if;
 if o.etapa not in ('separacao','estoque_pronto') or exists(select 1 from cd_motorista_cargas where operacao_id=p_op) then raise exception 'Não é possível alterar a rota depois da primeira caixa coletada'; end if;
 if p_sessao is null then
   if o.rota_local_sessao is null then raise exception 'Esta separação não possui rota local'; end if;
   update cd_operacoes set rota_local_sessao=null,rota='',revisao=revisao+1,atualizado_em=now() where id=p_op;
 else
   select * into s from cd_motorista_testes where id=p_sessao for update;
   if not found or not s.ativo or s.expira_em<now() or s.rota->>'routeOnly'<>'true' then raise exception 'Rota local indisponível'; end if;
   if s.rota#>>'{stops,0,status}'='concluida' then raise exception 'Esta rota já foi concluída'; end if;
   if not exists(select 1 from jsonb_array_elements_text(s.rota#>'{stops,0,vmLocationIds}') v(value) where v.value=o.local_id) then raise exception 'A loja desta separação não pertence à rota'; end if;
   if trim(o.rota)<>'' and o.rota_local_sessao is null then raise exception 'Esta separação já possui uma rota. Revise o vínculo atual'; end if;
   update cd_operacoes set rota_local_sessao=s.id,rota=s.rota->>'title',revisao=revisao+1,atualizado_em=now() where id=p_op;
 end if;
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_gestor,'rota-local',jsonb_build_object('rota',p_sessao,'motivo','Rota local: separação real no VM; chegada e entrega não são enviadas ao Geral'));
end $$;
revoke all on function public.cd_motorista_vincular_rota_local(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.cd_motorista_vincular_rota_local(uuid,uuid,uuid,integer) to service_role;


