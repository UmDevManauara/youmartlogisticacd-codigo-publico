-- Local operational exceptions. Never changes VM counts or Geral data.
alter table public.cd_operacoes drop constraint if exists cd_operacoes_etapa_check;
alter table public.cd_operacoes add constraint cd_operacoes_etapa_check check(etapa in ('separacao','estoque_pronto','coletado','transito','entregue','conferindo','abastecido','retornado_cd'));
create table if not exists public.cd_ocorrencias (
 id uuid primary key, sessao_id uuid references public.cd_motorista_testes(id),
 destino_sessao uuid references public.cd_motorista_testes(id), operacao_id uuid references public.cd_operacoes(id),
 tipo text not null check(tipo in ('fora_rota','avaria','divergencia','transferencia','entrega_frustrada','correcao','retorno','outro')),
 caixa text not null default '', motivo text not null check(length(trim(motivo)) between 5 and 1000),
 status text not null default 'aberta' check(status in ('aberta','em_tratamento','autorizada','resolvida','recusada')),
 decisao text, responsavel uuid, registrado_por uuid not null, dados jsonb not null default '{}',
 criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now()
);
create index if not exists cd_ocorrencias_fila on public.cd_ocorrencias(status,criado_em);
create index if not exists cd_ocorrencias_op on public.cd_ocorrencias(operacao_id);
create table if not exists public.cd_ocorrencias_eventos (
 id uuid primary key, ocorrencia_id uuid not null references public.cd_ocorrencias(id),
 ator uuid not null, acao text not null, detalhes jsonb not null, criado_em timestamptz not null default now()
);
create table if not exists public.cd_rotas_encerramentos (
 sessao_id uuid primary key references public.cd_motorista_testes(id), ator uuid not null,
 status text not null check(status in ('concluida','pendencias')), motivo text not null,
 resumo jsonb not null, criado_em timestamptz not null default now()
);
create table if not exists public.cd_rotas_encerramentos_eventos (
 id uuid primary key default gen_random_uuid(),sessao_id uuid not null references public.cd_motorista_testes(id),ator uuid not null,acao text not null,motivo text not null,resumo jsonb not null,criado_em timestamptz not null default now()
);
alter table public.cd_ocorrencias enable row level security;
alter table public.cd_ocorrencias_eventos enable row level security;
alter table public.cd_rotas_encerramentos enable row level security;
alter table public.cd_rotas_encerramentos_eventos enable row level security;
revoke all on public.cd_ocorrencias,public.cd_ocorrencias_eventos,public.cd_rotas_encerramentos from public,anon,authenticated;
grant all on public.cd_ocorrencias,public.cd_ocorrencias_eventos,public.cd_rotas_encerramentos to service_role;
revoke all on public.cd_rotas_encerramentos_eventos from public,anon,authenticated;
grant all on public.cd_rotas_encerramentos_eventos to service_role;

create or replace function public.cd_ocorrencia_criar(p_id uuid,p_sessao uuid,p_op uuid,p_ator uuid,p_tipo text,p_caixa text,p_motivo text,p_dados jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r cd_ocorrencias; o cd_operacoes;
begin
 if p_sessao is not null then
  perform 1 from cd_motorista_testes where id=p_sessao for update;
  if not found then raise exception 'Rota indisponível'; end if;
 end if;
 select * into r from cd_ocorrencias where id=p_id;
 if found then
  if r.registrado_por<>p_ator or r.sessao_id is distinct from p_sessao or r.operacao_id is distinct from p_op or r.tipo<>p_tipo or r.caixa<>p_caixa or r.motivo<>p_motivo or r.dados<>p_dados then raise exception 'Identificador já utilizado'; end if;
  return to_jsonb(r);
 end if;
 if p_op is not null then
  select * into o from cd_operacoes where id=p_op for update;
  if not found or (p_sessao is not null and coalesce(o.rota_local_sessao,o.teste_sessao) is distinct from p_sessao) then raise exception 'Mercadoria de outra rota'; end if;
  if p_caixa<>'' and not exists(select 1 from jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b where b->>'code'=p_caixa) then raise exception 'Caixa não pertence à mercadoria'; end if;
 elsif p_tipo<>'fora_rota' then raise exception 'Selecione a mercadoria'; end if;
 insert into cd_ocorrencias(id,sessao_id,operacao_id,tipo,caixa,motivo,registrado_por,dados)
 values(p_id,p_sessao,p_op,p_tipo,p_caixa,p_motivo,p_ator,p_dados) returning * into r;
 insert into cd_ocorrencias_eventos values(gen_random_uuid(),p_id,p_ator,'aberta',jsonb_build_object('motivo',p_motivo),now());
 if p_op is not null then insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_ator,'ocorrencia-aberta',jsonb_build_object('ocorrencia',p_id,'tipo',p_tipo,'caixa',p_caixa,'motivo',p_motivo)); end if;
 return to_jsonb(r);
end $$;

create or replace function public.cd_ocorrencia_decidir(p_id uuid,p_evento uuid,p_ator uuid,p_acao text,p_motivo text,p_destino uuid default null,p_caixa text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare r cd_ocorrencias; c cd_motorista_cargas; t cd_motorista_testes; o cd_operacoes; ev cd_ocorrencias_eventos; codes text[]; received text[]; sid uuid;
begin
 -- Same lock order as driver: route, operation, occurrence, cargo.
 select sessao_id,operacao_id into sid,o.id from cd_ocorrencias where id=p_id;
 perform 1 from cd_motorista_testes where id in (sid,p_destino) order by id for update;
 if o.id is not null then perform 1 from cd_operacoes where id=o.id for update; end if;
 select * into r from cd_ocorrencias where id=p_id for update;
 if not found then raise exception 'Ocorrência não encontrada'; end if;
 select * into ev from cd_ocorrencias_eventos where id=p_evento;
 if found then
  if ev.ocorrencia_id<>p_id or ev.ator<>p_ator or ev.acao<>p_acao or ev.detalhes<>jsonb_build_object('motivo',p_motivo,'destino',p_destino,'caixa',p_caixa) then raise exception 'Comando já utilizado'; end if;
  return to_jsonb(r);
 end if;
 if length(trim(p_motivo))<5 then raise exception 'Informe o motivo da decisão'; end if;
 if r.status in ('resolvida','recusada') then raise exception 'Ocorrência já encerrada'; end if;
 if r.operacao_id is not null then select * into o from cd_operacoes where id=r.operacao_id; select * into c from cd_motorista_cargas where operacao_id=r.operacao_id for update; end if;
 if r.operacao_id is not null and r.sessao_id is not null and coalesce(o.rota_local_sessao,o.teste_sessao) is distinct from r.sessao_id and p_acao not in ('assumir','recusar','resolver') then raise exception 'A carga mudou de rota. Registre uma ocorrência no responsável atual'; end if;
 if p_acao='assumir' then if r.status<>'autorizada' then r.status:='em_tratamento'; end if; r.responsavel:=p_ator;
 elsif p_acao='recusar' then
  if r.tipo='transferencia' and jsonb_array_length(coalesce(r.dados->'recebidas','[]'))>0 then raise exception 'Há caixas já conferidas no destino. Conclua o recebimento ou concilie com a gestão'; end if;
  r.status:='recusada'; r.responsavel:=p_ator;
 elsif p_acao='resolver' then
  if r.tipo in ('transferencia','correcao','retorno') then raise exception 'Use a ação específica para esta ocorrência'; end if;
  if r.dados->>'tratamento'='retorno_cd' and not(r.dados ? 'retorno_recebido_em') then raise exception 'Confirme a etiqueta recebida no CD antes de resolver'; end if;
  r.status:='resolvida'; r.responsavel:=p_ator;
 elsif p_acao='autorizar-parcial' then
  if r.tipo<>'avaria' or r.operacao_id is null or r.caixa='' then raise exception 'Selecione uma avaria vinculada à caixa'; end if;
  r.status:='autorizada';r.responsavel:=p_ator;r.dados:=r.dados||jsonb_build_object('tratamento','entrega_parcial');
 elsif p_acao='autorizar-retorno' then
  if exists(select 1 from cd_ocorrencias where operacao_id=r.operacao_id and tipo='transferencia' and status='autorizada') then raise exception 'Conclua ou cancele a transferência antes de autorizar retorno'; end if;
  if r.caixa='' or c.operacao_id is null or not(r.caixa=any(c.coletadas)) or r.caixa=any(c.entregues) or c.entregue_em is not null then raise exception 'Retorno exige caixa coletada e ainda não entregue'; end if;
  r.status:='autorizada'; r.dados:=r.dados||jsonb_build_object('tratamento','retorno_cd'); r.responsavel:=p_ator;
 elsif p_acao='receber-retorno' then
  if r.status<>'autorizada' or r.dados->>'tratamento'<>'retorno_cd' or p_caixa<>r.caixa then raise exception 'Confira a etiqueta da caixa autorizada para retorno'; end if;
  r.status:='resolvida'; r.dados:=r.dados||jsonb_build_object('retorno_recebido_em',now(),'recebido_por',p_ator);
  if not exists(select 1 from unnest(c.coletadas) code where code<>r.caixa and not exists(select 1 from cd_ocorrencias x where x.operacao_id=r.operacao_id and x.caixa=code and x.dados ? 'retorno_recebido_em')) then
   update cd_operacoes set etapa='retornado_cd',revisao=revisao+1,atualizado_em=now() where id=r.operacao_id;
  end if;
 elsif p_acao='corrigir' then
  if r.tipo<>'correcao' or c.entregue_em is not null then raise exception 'Entrega concluída exige conciliação; leitura preservada'; end if;
  if r.dados->>'correction'='load' then
   if c.saiu_em is not null then raise exception 'Após a saída use retorno ou transferência'; end if;
   if not(r.caixa=any(c.coletadas)) then raise exception 'Caixa não coletada'; end if;
   update cd_motorista_cargas set coletadas=array_remove(coletadas,r.caixa),atualizado_em=now() where operacao_id=r.operacao_id;
   update cd_operacoes set etapa=case when cardinality(array_remove(c.coletadas,r.caixa))=0 then 'estoque_pronto' else 'coletado' end,revisao=revisao+1,atualizado_em=now() where id=r.operacao_id;
  elsif r.dados->>'correction'='unload' then
   if not(r.caixa=any(c.entregues)) then raise exception 'Caixa não descarregada'; end if;
   update cd_motorista_cargas set entregues=array_remove(entregues,r.caixa),atualizado_em=now() where operacao_id=r.operacao_id;
   update cd_operacoes set revisao=revisao+1,atualizado_em=now() where id=r.operacao_id;
  else raise exception 'Selecione a leitura a corrigir'; end if;
  r.status:='resolvida'; r.responsavel:=p_ator;
 elsif p_acao='autorizar-transferencia' then
  if r.status='autorizada' then raise exception 'Transferência já autorizada; preserve as leituras de recebimento'; end if;
  if exists(select 1 from cd_ocorrencias where operacao_id=r.operacao_id and id<>r.id and ((tipo='transferencia' and status='autorizada') or (dados->>'tratamento'='retorno_cd' and status in ('autorizada','resolvida')) or (tipo='avaria' and status in ('aberta','em_tratamento')))) then raise exception 'Há avaria, retorno ou outra transferência pendente nesta carga'; end if;
  if r.tipo<>'transferencia' or c.saiu_em is null or c.entregue_em is not null or cardinality(c.entregues)>0 or cardinality(c.coletadas)<>cardinality(c.previstas) then raise exception 'Transfira a carga completa, em trânsito e sem descarga iniciada'; end if;
  select * into t from cd_motorista_testes where id=p_destino and ativo and expira_em>now() and rota->>'routeOnly'='true' and rota->>'date'=c.data_rota::text;
  if not found or t.id=r.sessao_id or t.rota#>>'{driver,id}'=c.motorista_id::text then raise exception 'Escolha outra rota ativa do mesmo dia'; end if;
  if exists(select 1 from cd_rotas_encerramentos where sessao_id=t.id) then raise exception 'A gestão precisa reabrir a rota de destino'; end if;
  if not exists(select 1 from jsonb_array_elements(t.rota->'stops') st,jsonb_array_elements_text(st->'vmLocationIds') v where v=o.local_id) then raise exception 'A loja não pertence à rota de destino'; end if;
  if exists(select 1 from cd_operacoes x where x.rota_local_sessao=t.id) and not exists(select 1 from cd_motorista_cargas where teste_sessao=t.id and saiu_em is not null) then raise exception 'O caminhão de destino precisa confirmar a saída primeiro'; end if;
  r.destino_sessao:=p_destino; r.status:='autorizada'; r.responsavel:=p_ator;
  r.dados:=r.dados||jsonb_build_object('caixas_transferencia',to_jsonb(c.coletadas),'recebidas','[]'::jsonb);
 elsif p_acao='receber-transferencia' then
  if r.tipo<>'transferencia' or r.status<>'autorizada' or r.destino_sessao is null then raise exception 'Transferência não autorizada'; end if;
  select array_agg(v) into codes from jsonb_array_elements_text(r.dados->'caixas_transferencia') v;
  if not(p_caixa=any(codes)) then raise exception 'Caixa não pertence a esta transferência'; end if;
  select coalesce(array_agg(v),'{}') into received from jsonb_array_elements_text(coalesce(r.dados->'recebidas','[]'))v;
  if not(p_caixa=any(received)) then received:=array_append(received,p_caixa); end if;
  r.dados:=r.dados||jsonb_build_object('recebidas',to_jsonb(received));
  if cardinality(received)=cardinality(codes) then
   select * into t from cd_motorista_testes where id=r.destino_sessao and ativo and expira_em>now() for update;
   if not found then raise exception 'Rota de destino indisponível'; end if;
   if c.entregue_em is not null or cardinality(c.entregues)>0 or c.coletadas<>codes then raise exception 'A carga mudou; gestão precisa revisar'; end if;
   r.status:='resolvida';
   update cd_ocorrencias set status=r.status,dados=r.dados where id=r.id;
   update cd_operacoes set rota_local_sessao=t.id,rota=t.rota->>'title',etapa='transito',revisao=revisao+1,atualizado_em=now() where id=o.id;
   update cd_motorista_cargas set motorista_id=(t.rota#>>'{driver,id}')::uuid,usuario_id=t.ator_id,
    parada_id=(select (st->>'id')::uuid from jsonb_array_elements(t.rota->'stops')st where exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds')v where v=o.local_id) limit 1),
    rota_id=t.id,teste_sessao=t.id,chegou_em=null,gps=null,geral_pendente=false,pendencia='Carga recebida por transferência autorizada',atualizado_em=now() where operacao_id=o.id;
  end if;
 else raise exception 'Ação inválida'; end if;
 r.decisao:=p_motivo; r.atualizado_em:=now();
 update cd_ocorrencias set status=r.status,decisao=r.decisao,responsavel=r.responsavel,destino_sessao=r.destino_sessao,dados=r.dados,atualizado_em=r.atualizado_em where id=r.id;
 insert into cd_ocorrencias_eventos values(p_evento,r.id,p_ator,p_acao,jsonb_build_object('motivo',p_motivo,'destino',p_destino,'caixa',p_caixa),now());
 if r.operacao_id is not null then insert into cd_eventos(operacao_id,ator,acao,detalhes) values(r.operacao_id,p_ator,'ocorrencia-'||p_acao,jsonb_build_object('ocorrencia',r.id,'motivo',p_motivo,'caixa',p_caixa)); end if;
 return to_jsonb(r);
end $$;

-- The only exception to the binding lock is a fully received, approved transfer.
create or replace function public.cd_motorista_travar_vinculo()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.rota_local_sessao is distinct from old.rota_local_sessao then
  perform 1 from cd_motorista_testes where id in (old.rota_local_sessao,new.rota_local_sessao) order by id for update;
  if exists(select 1 from cd_rotas_encerramentos where sessao_id=new.rota_local_sessao) then raise exception 'Rota encerrada. A gestão precisa reabrir antes de adicionar cargas'; end if;
  if exists(select 1 from cd_motorista_cargas where teste_sessao in (old.rota_local_sessao,new.rota_local_sessao) and saiu_em is not null)
   and not exists(select 1 from cd_ocorrencias where operacao_id=new.id and tipo='transferencia' and status='resolvida' and sessao_id=old.rota_local_sessao and destino_sessao=new.rota_local_sessao) then
   raise exception 'Trajeto iniciado. Solicite transferência autorizada';
  end if;
 end if;
 return new;
end $$;

create or replace function public.cd_rota_resumo(p_sessao uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 select jsonb_build_object('ocorrencias_abertas',(select count(*) from cd_ocorrencias where (sessao_id=p_sessao or destino_sessao=p_sessao) and status not in ('resolvida','recusada')),
 'trajeto_iniciado',exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) or exists(select 1 from cd_ocorrencias where sessao_id=p_sessao and tipo='transferencia' and status='resolvida'),
 'caixas_pendentes',(select coalesce(sum(cardinality(c.coletadas)-cardinality(c.entregues)-(select count(*) from unnest(c.coletadas) code where exists(select 1 from cd_ocorrencias r where r.operacao_id=c.operacao_id and r.caixa=code and r.dados ? 'retorno_recebido_em'))),0) from cd_motorista_cargas c where c.teste_sessao=p_sessao),
 'entregas_pendentes',(select count(*) from cd_motorista_cargas c where c.teste_sessao=p_sessao and c.entregue_em is null and exists(select 1 from unnest(c.coletadas) code where not exists(select 1 from cd_ocorrencias r where r.operacao_id=c.operacao_id and r.caixa=code and r.dados ? 'retorno_recebido_em'))),
 'coleta_pendente',not coalesce((select (cd_motorista_saida_estado(p_sessao)->>'complete')::boolean),false) and not exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) and not exists(select 1 from cd_ocorrencias where sessao_id=p_sessao and tipo='transferencia' and status='resolvida'),
 'encerramento',(select to_jsonb(e) from cd_rotas_encerramentos e where sessao_id=p_sessao));
$$;
create or replace function public.cd_rota_encerrar(p_sessao uuid,p_ator uuid,p_motivo text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r jsonb; state text;
begin
 perform 1 from cd_motorista_testes where id=p_sessao and ativo and expira_em>now() for update;
 if not found then raise exception 'Rota indisponível'; end if;
 r:=cd_rota_resumo(p_sessao);
 if exists(select 1 from cd_rotas_encerramentos where sessao_id=p_sessao and status='concluida') then return r; end if;
 state:=case when (r->>'ocorrencias_abertas')::int>0 or (r->>'caixas_pendentes')::int>0 or (r->>'entregas_pendentes')::int>0 or (r->>'coleta_pendente')::boolean then 'pendencias' else 'concluida' end;
 if state='pendencias' and length(trim(p_motivo))<5 then raise exception 'Explique as pendências antes de encerrar'; end if;
 insert into cd_rotas_encerramentos values(p_sessao,p_ator,state,p_motivo,r,now()) on conflict(sessao_id) do update set ator=excluded.ator,status=excluded.status,motivo=excluded.motivo,resumo=excluded.resumo,criado_em=excluded.criado_em;
 insert into cd_rotas_encerramentos_eventos(sessao_id,ator,acao,motivo,resumo) values(p_sessao,p_ator,state,p_motivo,r);
 return cd_rota_resumo(p_sessao);
end $$;
revoke all on function public.cd_ocorrencia_criar(uuid,uuid,uuid,uuid,text,text,text,jsonb),public.cd_ocorrencia_decidir(uuid,uuid,uuid,text,text,uuid,text),public.cd_rota_resumo(uuid),public.cd_rota_encerrar(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cd_ocorrencia_criar(uuid,uuid,uuid,uuid,text,text,text,jsonb),public.cd_ocorrencia_decidir(uuid,uuid,uuid,text,text,uuid,text),public.cd_rota_resumo(uuid),public.cd_rota_encerrar(uuid,uuid,text) to service_role;

create or replace function public.cd_ocorrencias_listar()
returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(item order by prioridade,criado_em),'[]') from (
 select (to_jsonb(r)||jsonb_build_object('dados',r.dados-'photo','cd_operacoes',case when o.id is not null then jsonb_build_object('local_nome',o.local_nome,'rota',o.rota,'etapa',o.etapa) else null end)) item,
 case when r.status in ('resolvida','recusada') then 1 else 0 end prioridade,r.criado_em
 from cd_ocorrencias r left join cd_operacoes o on o.id=r.operacao_id
 where r.status not in ('resolvida','recusada') or r.id in (select id from cd_ocorrencias where status in ('resolvida','recusada') order by atualizado_em desc limit 100)
 order by case when r.status in ('resolvida','recusada') then 1 else 0 end,r.criado_em desc) rows;
$$;
revoke all on function public.cd_ocorrencias_listar() from public,anon,authenticated;
grant execute on function public.cd_ocorrencias_listar() to service_role;

-- A completed store check with a difference creates an occurrence in the same transaction.
create or replace function public.cd_detectar_divergencia()
returns trigger language plpgsql security definer set search_path=public as $$
declare o cd_operacoes; differences jsonb;
begin
 if new.acao<>'concluir-abastecimento' then return new; end if;
 select * into o from cd_operacoes where id=new.operacao_id;
 select jsonb_agg(jsonb_build_object('product',line->>'name','sent',sent,'received',received)) into differences from (
  select line,coalesce((o.dados#>>array['entries',line->>'id','quantity'])::numeric,0) sent,
   coalesce((o.dados#>>array['storeCheck','entries',line->>'id'])::numeric,0) received
  from jsonb_array_elements(coalesce(o.dados->'products','[]'))line
  union all
  select line,coalesce((line->>'quantity')::numeric,0),coalesce((o.dados#>>array['storeCheck','entries',line->>'lineId'])::numeric,0)
  from jsonb_array_elements(coalesce(o.dados->'packs','[]'))line
 ) checked where sent<>received;
 if differences is not null then
  perform cd_ocorrencia_criar(gen_random_uuid(),coalesce(o.rota_local_sessao,o.teste_sessao),o.id,new.ator,'divergencia','','Diferença entre mercadoria enviada e conferida na loja',jsonb_build_object('differences',differences,'store_check',o.dados->'storeCheck'));
 end if;
 return new;
end $$;
drop trigger if exists cd_detectar_divergencia on public.cd_eventos;
create trigger cd_detectar_divergencia after insert on public.cd_eventos for each row execute function public.cd_detectar_divergencia();
revoke all on function public.cd_detectar_divergencia() from public,anon,authenticated;

create or replace function public.cd_rotas_resumos()
returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'nome',s.rota->>'title','motorista',s.rota#>>'{driver,name}','data',s.rota->>'date','resumo',cd_rota_resumo(s.id))),'[]') from cd_motorista_testes s where s.rota->>'routeOnly'='true' and (s.ativo or exists(select 1 from cd_rotas_encerramentos e where e.sessao_id=s.id));
$$;
revoke all on function public.cd_rotas_resumos() from public,anon,authenticated;
grant execute on function public.cd_rotas_resumos() to service_role;

create or replace function public.cd_rota_reabrir(p_sessao uuid,p_ator uuid,p_motivo text)
returns void language plpgsql security definer set search_path=public as $$
declare r cd_rotas_encerramentos;
begin
 perform 1 from cd_motorista_testes where id=p_sessao for update;
 if length(trim(p_motivo))<5 then raise exception 'Informe o motivo da reabertura'; end if;
 select * into r from cd_rotas_encerramentos where sessao_id=p_sessao for update;
 if not found then raise exception 'Rota não está encerrada'; end if;
 insert into cd_rotas_encerramentos_eventos(sessao_id,ator,acao,motivo,resumo) values(p_sessao,p_ator,'reaberta',p_motivo,to_jsonb(r));
 delete from cd_rotas_encerramentos where sessao_id=p_sessao;
end $$;
revoke all on function public.cd_rota_reabrir(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cd_rota_reabrir(uuid,uuid,text) to service_role;

-- During an authorized transfer the source cannot unload the same cargo.
create or replace function public.cd_proteger_custodia()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.saiu_em is not null and old.saiu_em is null and exists(select 1 from cd_ocorrencias r where r.operacao_id=new.operacao_id and r.tipo='avaria' and r.status in ('aberta','em_tratamento')) then raise exception 'Avaria aguardando decisão da gestão antes da saída'; end if;
 if new.entregues is distinct from old.entregues or new.entregue_em is distinct from old.entregue_em then
  if exists(select 1 from cd_ocorrencias where operacao_id=new.operacao_id and tipo='transferencia' and status='autorizada') then raise exception 'Transferência autorizada em andamento. Aguarde o recebimento'; end if;
  if exists(select 1 from cd_ocorrencias r where r.operacao_id=new.operacao_id and r.status in ('autorizada','resolvida') and r.dados->>'tratamento'='retorno_cd' and r.caixa=any(new.entregues) and not(r.caixa=any(old.entregues))) then raise exception 'Caixa autorizada para retorno não pode ser descarregada como entrega'; end if;
  if exists(select 1 from cd_ocorrencias r where r.operacao_id=new.operacao_id and r.tipo='avaria' and r.status in ('aberta','em_tratamento') and r.caixa=any(new.entregues) and not(r.caixa=any(old.entregues))) then raise exception 'Avaria aguardando decisão da gestão antes da descarga'; end if;
 end if;
 return new;
end $$;
drop trigger if exists cd_proteger_custodia on public.cd_motorista_cargas;
create trigger cd_proteger_custodia before update on public.cd_motorista_cargas for each row execute function public.cd_proteger_custodia();
revoke all on function public.cd_proteger_custodia() from public,anon,authenticated;

-- Preserve the current driver RPC and all its existing guards; broaden only the
-- delivery completeness check to account for explicitly authorized returned boxes.
do $$
declare definition text; old_check text := 'if cardinality(c.entregues)<>cardinality(c.coletadas) then raise exception ''Leia todas as caixas descarregadas''; end if;';
 new_check text := 'if exists(select 1 from unnest(c.coletadas) code where not(code=any(c.entregues)) and not exists(select 1 from cd_ocorrencias r where r.operacao_id=p_op and r.caixa=code and r.status in (''autorizada'',''resolvida'') and r.dados->>''tratamento''=''retorno_cd'')) then raise exception ''Leia as caixas descarregadas ou aguarde autorização de retorno''; end if; if cardinality(c.entregues)=0 then raise exception ''Sem caixas entregues; registre retorno ao CD''; end if;';
begin
 select pg_get_functiondef('public.cd_motorista_registrar(uuid,uuid,uuid,uuid,uuid,uuid,date,text,text,timestamptz,jsonb)'::regprocedure) into definition;
 if position(old_check in definition)>0 then execute replace(definition,old_check,new_check);
 elsif position('Leia as caixas descarregadas ou aguarde autorização de retorno' in definition)=0 then raise exception 'Verifique a versão da função de entrega antes de aplicar'; end if;
end $$;
