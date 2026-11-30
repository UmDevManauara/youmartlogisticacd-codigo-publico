-- Exceptional management corrections are explicit, revision checked and fully audited.
alter table public.cd_abastecimento_vm add column if not exists origem text not null default 'app';
create or replace function public.cd_gestao_etapa(p_op uuid,p_cmd uuid,p_hash text,p_revisao integer,p_ator uuid,p_etapa text,p_motivo text,p_rota uuid default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;c cd_motorista_cargas;receipt cd_comandos;s cd_motorista_testes;st jsonb;codes text[];before_state jsonb;sid uuid;
begin
 select coalesce(rota_local_sessao,teste_sessao) into sid from cd_operacoes where id=p_op;
 perform 1 from cd_motorista_testes where id in(sid,p_rota) order by id for update;
 select * into o from cd_operacoes where id=p_op for update;
 if not found then raise exception 'Operação indisponível';end if;
 select * into receipt from cd_comandos where id=p_cmd;
 if found then
  if receipt.operacao_id<>p_op or receipt.ator<>p_ator or receipt.hash<>p_hash then raise exception 'Comando já utilizado';end if;
  return to_jsonb(o);
 end if;
 if o.revisao<>p_revisao then raise exception 'Operação alterada. Atualize antes de continuar';end if;
 if coalesce(o.rota_local_sessao,o.teste_sessao) is distinct from sid then raise exception 'Rota alterada. Atualize';end if;
 if length(trim(p_motivo)) not between 5 and 500 then raise exception 'Informe o motivo da alteração';end if;
 if o.etapa not in ('estoque_pronto','coletado','transito','entregue','conferindo') or p_etapa not in ('estoque_pronto','coletado','transito','entregue','conferindo') then raise exception 'Etapa indisponível para correção';end if;
 if p_etapa=o.etapa and p_rota is null then raise exception 'Escolha outra etapa';end if;
 if exists(select 1 from cd_abastecimento_caixas where operacao_id=p_op) or exists(select 1 from cd_abastecimento_vm where operacao_id=p_op) then raise exception 'Já existe conferência ou aplicação. Revise o abastecimento antes de mudar a etapa';end if;
 if exists(select 1 from cd_ocorrencias where operacao_id=p_op and status in ('aberta','em_tratamento','autorizada')) then raise exception 'Resolva as ocorrências desta mercadoria antes de corrigir a etapa';end if;
 if (o.sync->>'vmState') is distinct from 'separated' or exists(select 1 from jsonb_array_elements(o.dados->'boxes') b where b->>'status'<>'closed') then raise exception 'Conclua a separação e feche todas as caixas';end if;
 select coalesce(array_agg(b->>'code'),'{}'::text[]) into codes from jsonb_array_elements(o.dados->'boxes') b where b->>'status'='closed' and not coalesce((b->>'provisional')::boolean,false);
 if cardinality(codes)=0 then raise exception 'Nenhuma caixa pronta';end if;
 select * into c from cd_motorista_cargas where operacao_id=p_op for update;
 before_state:=jsonb_build_object('etapa',o.etapa,'rota',sid,'carga',to_jsonb(c));
 sid:=coalesce(p_rota,sid);
 if sid is not null then
  select * into s from cd_motorista_testes where id=sid and ativo and expira_em>now();
  if not found or exists(select 1 from cd_rotas_encerramentos where sessao_id=sid) then raise exception 'Rota indisponível ou encerrada';end if;
  select b into st from jsonb_array_elements(s.rota->'stops') b where exists(select 1 from jsonb_array_elements_text(b->'vmLocationIds') x where x=o.local_id) limit 1;
  if st is null then raise exception 'A loja não pertence à rota';end if;
  if p_rota is not null and p_rota is distinct from coalesce(o.rota_local_sessao,o.teste_sessao) and exists(select 1 from cd_motorista_cargas where teste_sessao=p_rota and saiu_em is not null) then raise exception 'A nova rota já iniciou o trajeto';end if;
 elsif p_etapa<>'estoque_pronto' then raise exception 'Selecione a rota antes de avançar';end if;
 perform set_config('youmart.gestao_etapa',p_op::text,true);
 if sid is not null then
  insert into cd_motorista_cargas(operacao_id,motorista_id,usuario_id,parada_id,rota_id,data_rota,previstas,teste_sessao)
  values(p_op,(s.rota#>>'{driver,id}')::uuid,(s.rota#>>'{driver,userId}')::uuid,(st->>'id')::uuid,sid,(s.rota->>'date')::date,codes,sid)
  on conflict(operacao_id) do nothing;
  update cd_motorista_cargas set motorista_id=(s.rota#>>'{driver,id}')::uuid,usuario_id=(s.rota#>>'{driver,userId}')::uuid,parada_id=(st->>'id')::uuid,rota_id=sid,teste_sessao=sid,data_rota=(s.rota->>'date')::date,previstas=codes,
   coletadas=case when p_etapa='estoque_pronto' then '{}'::text[] else codes end,
   entregues=case when p_etapa in ('entregue','conferindo') then codes else '{}'::text[] end,
   saiu_em=case when p_etapa in ('transito','entregue','conferindo') then coalesce(c.saiu_em,now()) end,
   chegou_em=case when p_etapa in ('entregue','conferindo') then coalesce(c.chegou_em,now()) end,
   entregue_em=case when p_etapa in ('entregue','conferindo') then coalesce(c.entregue_em,now()) end,
   pendencia=null,gps=null,geral_pendente=false,atualizado_em=now() where operacao_id=p_op;
 end if;
 update cd_operacoes set etapa=p_etapa,rota_local_sessao=sid,rota=coalesce(s.rota->>'title',rota),revisao=revisao+1,atualizado_em=now() where id=p_op returning * into o;
 insert into cd_comandos(id,operacao_id,ator,hash,revisao) values(p_cmd,p_op,p_ator,p_hash,o.revisao);
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_ator,'gestao-corrigir-etapa',jsonb_build_object('motivo',p_motivo,'antes',before_state,'depois',jsonb_build_object('etapa',p_etapa,'rota',sid),'comando',p_cmd,'origem','Gestão de Logística'));
 perform set_config('youmart.gestao_etapa','',true);
 return to_jsonb(o);
end $$;
revoke all on function public.cd_gestao_etapa(uuid,uuid,text,integer,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.cd_gestao_etapa(uuid,uuid,text,integer,uuid,text,text,uuid) to service_role;

-- No VM HTTP writes: this management action is intentionally simulation-only.
create or replace function public.cd_gestao_abastecer_simulacao(p_op uuid,p_cmd uuid,p_hash text,p_revisao integer,p_ator uuid,p_nome text,p_motivo text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;j cd_abastecimento_vm;b jsonb;pair record;m jsonb;totals jsonb:='{}';produto bigint;receipt cd_comandos;
begin
 select * into o from cd_operacoes where id=p_op for update;
 if not found or not o.simulacao then raise exception 'Escrita no VM desativada: ação disponível somente na simulação';end if;
 select * into receipt from cd_comandos where id=p_cmd;
 if found then
  if receipt.operacao_id<>p_op or receipt.ator<>p_ator or receipt.hash<>p_hash then raise exception 'Comando já utilizado';end if;
  return to_jsonb(o);
 end if;
 if o.revisao<>p_revisao then raise exception 'Operação alterada. Atualize';end if;
 if length(trim(p_motivo)) not between 5 and 500 then raise exception 'Informe o motivo';end if;
 if o.etapa not in ('estoque_pronto','coletado','transito','entregue','conferindo') then raise exception 'Mercadoria indisponível';end if;
 if exists(select 1 from cd_abastecimento_vm where operacao_id=p_op) or exists(select 1 from cd_abastecimento_caixas where operacao_id=p_op) then raise exception 'Já existe conferência ou aplicação. Continue pelo App Abastecimento';end if;
 if exists(select 1 from cd_motorista_cargas where operacao_id=p_op and cardinality(coletadas)>cardinality(entregues)) then raise exception 'Existem caixas sob responsabilidade do caminhão. Conclua a descarga ou corrija a etapa antes de abastecer';end if;
 if exists(select 1 from cd_ocorrencias where operacao_id=p_op and status in ('aberta','em_tratamento','autorizada')) then raise exception 'Resolva as ocorrências antes de abastecer';end if;
 if (o.sync->>'vmState') is distinct from 'separated' or coalesce(jsonb_array_length(o.dados->'packs'),0)>0 or exists(select 1 from jsonb_array_elements(o.dados->'boxes') bx where bx->>'status'<>'closed' or coalesce((bx->>'provisional')::boolean,false)) then raise exception 'Conclua a separação com etiquetas definitivas';end if;
 select coalesce(jsonb_agg(value),'[]') into m from jsonb_array_elements(o.dados->'boxes');
 if jsonb_array_length(m)=0 then raise exception 'Nenhuma caixa pronta';end if;
 for b in select value from jsonb_array_elements(m) loop
  for pair in select key,value from jsonb_each_text(b->'items') loop
   totals:=jsonb_set(totals,array[pair.key],to_jsonb(coalesce((totals->>pair.key)::bigint,0)+pair.value::bigint));
  end loop;
 end loop;
 for pair in select key,value from jsonb_each_text(totals) loop
  select (l#>>'{good,id}')::bigint into produto from jsonb_array_elements(o.original->'lines') l where l->>'id'=pair.key;
  if produto is null then raise exception 'Produto não identificado';end if;
  insert into cd_simulacao_estoque(local_id,produto_id,quantidade) values(o.local_id,produto,pair.value::bigint)
  on conflict(local_id,produto_id) do update set quantidade=cd_simulacao_estoque.quantidade+excluded.quantidade,atualizado_em=now();
 end loop;
 insert into cd_abastecimento_vm(operacao_id,usuario_id,estado,contagens,manifesto,origem) values(p_op,p_ator,'confirmado',totals,m,'gestao');
 perform set_config('youmart.abastecimento_op',p_op::text,true);
 update cd_operacoes set etapa='abastecido',dados=jsonb_set(dados,'{storeCheck}',jsonb_build_object('entries',totals,'startedAt',now(),'finishedAt',now(),'checkedBy',p_nome)),revisao=revisao+1,atualizado_em=now() where id=p_op returning * into o;
 perform cd_registrar_estado_vm(o.id,o.vm_id,'applied',now());
 insert into cd_comandos(id,operacao_id,ator,hash,revisao) values(p_cmd,p_op,p_ator,p_hash,o.revisao);
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_ator,'gestao-abastecer-simulacao',jsonb_build_object('motivo',p_motivo,'simulation',true,'contagens',totals,'responsavel',p_nome,'origem','Gestão de Logística'));
 return to_jsonb(o);
end $$;
revoke all on function public.cd_gestao_abastecer_simulacao(uuid,uuid,text,integer,uuid,text,text) from public,anon,authenticated;
grant execute on function public.cd_gestao_abastecer_simulacao(uuid,uuid,text,integer,uuid,text,text) to service_role;

create or replace function public.cd_motorista_travar_saida()
returns trigger language plpgsql security definer set search_path=public as $$
declare sid uuid; e jsonb;
begin
 if current_setting('youmart.gestao_etapa',true)=new.operacao_id::text then return new;end if;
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

create or replace function public.cd_motorista_travar_vinculo()
returns trigger language plpgsql security definer set search_path=public as $$
declare source_day date; target_day date;
begin
 if current_setting('youmart.gestao_etapa',true)=new.id::text then return new;end if;
 if new.rota_local_sessao is distinct from old.rota_local_sessao then
  perform 1 from cd_motorista_testes where id in (old.rota_local_sessao,new.rota_local_sessao) order by id for update;
  if exists(select 1 from cd_rotas_encerramentos where sessao_id=new.rota_local_sessao) then raise exception 'Rota encerrada. A gestão precisa reabrir antes de adicionar cargas'; end if;
  select (rota->>'date')::date into source_day from cd_motorista_testes where id=old.rota_local_sessao;
  select (rota->>'date')::date into target_day from cd_motorista_testes where id=new.rota_local_sessao;
  if source_day < target_day and source_day < (now() at time zone 'America/Manaus')::date
    and old.etapa in ('separacao','estoque_pronto')
    and not exists(select 1 from cd_motorista_cargas where operacao_id=old.id)
    and not exists(select 1 from cd_motorista_cargas where teste_sessao=new.rota_local_sessao and saiu_em is not null)
    and not exists(select 1 from cd_ocorrencias where sessao_id=new.rota_local_sessao and tipo='transferencia' and status='resolvida') then
   return new;
  end if;
  if exists(select 1 from cd_motorista_cargas where teste_sessao in (old.rota_local_sessao,new.rota_local_sessao) and saiu_em is not null)
   and not exists(select 1 from cd_ocorrencias where operacao_id=new.id and tipo='transferencia' and status='resolvida' and sessao_id=old.rota_local_sessao and destino_sessao=new.rota_local_sessao) then
   raise exception 'Trajeto iniciado. Solicite transferência autorizada';
  end if;
 end if;
 return new;
end $$;
