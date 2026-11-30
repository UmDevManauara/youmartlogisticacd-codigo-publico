-- Requires migration 0055 and one ready simulation, one replenisher and one route.
-- Every fixture and side effect is rolled back; no VM calls are made.
begin;
-- Execute with migration inside BEGIN/ROLLBACK. No changes to real operational records.
do $$
declare seed cd_operacoes; src uuid; child uuid; ev uuid; actor uuid; found_local uuid; d jsonb; p jsonb; fixture cd_operacoes;
begin
 select o.* into seed from cd_operacoes o where o.simulacao and o.etapa='estoque_pronto' and jsonb_array_length(o.dados->'boxes')>0 order by o.criado_em desc limit 1;
 select user_id into actor from equipe_operacao_cd where ativo and perfil='repositor' limit 1;
 select id into found_local from cd_locais where vm_location_id::text<>seed.local_id limit 1;
 if seed.id is null then raise exception 'Test seed missing';end if;
 src:=gen_random_uuid();ev:=gen_random_uuid();
 p:=jsonb_build_array(jsonb_build_object('id','fixture-line','name','Fixture product','requested',4,'barcodes','[]'::jsonb));
 d:=seed.dados||jsonb_build_object('products',p,'entries',jsonb_build_object('fixture-line',jsonb_build_object('quantity',4,'confirmed',true)),
 'boxes',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'code','FIX-REC-A','number',1,'status','closed','items',jsonb_build_object('fixture-line',2)),
 jsonb_build_object('id',gen_random_uuid(),'code','FIX-REC-B','number',2,'status','closed','items',jsonb_build_object('fixture-line',2))),'packs','[]'::jsonb);
 select * into fixture from jsonb_populate_record(null::cd_operacoes,to_jsonb(seed)||jsonb_build_object('id',src,'vm_id',nextval('cd_simulacao_vm_seq'),'simulacao_request',gen_random_uuid(),'dados',d,'etapa','estoque_pronto'));
 insert into cd_operacoes select fixture.*;
 insert into cd_motorista_cargas select (jsonb_populate_record(null::cd_motorista_cargas,to_jsonb(c)||jsonb_build_object('operacao_id',src,
 'previstas',jsonb_build_array('FIX-REC-A','FIX-REC-B'),'coletadas',jsonb_build_array('FIX-REC-A','FIX-REC-B'),'entregues','[]'::jsonb))).*
 from cd_motorista_cargas c limit 1;
 insert into cd_ocorrencias(id,operacao_id,tipo,caixa,motivo,registrado_por,dados)
 values(ev,src,'fora_rota','FIX-REC-A','Teste isolado com duas caixas',actor,jsonb_build_object('origem','App Abastecimento','pendencia_caixa',true,'local_encontrado_id',found_local));
 select operacao_id into child from cd_caixas_recuperacoes where ocorrencia_id=ev;
 if child is null or child=src then raise exception 'Multi-box recovery did not split';end if;
 if (select jsonb_array_length(dados->'boxes') from cd_operacoes where id=src)<>1 then raise exception 'Parent lost incorrect boxes';end if;
 if (select dados#>>'{boxes,0,code}' from cd_operacoes where id=src)<>'FIX-REC-B' then raise exception 'Wrong parent box';end if;
 if exists(select 1 from cd_motorista_cargas where operacao_id=src and ('FIX-REC-A'=any(previstas) or 'FIX-REC-A'=any(coletadas))) then raise exception 'Recovered box remained in original truck cargo';end if;
 if (select dados#>>'{products,0,requested}' from cd_operacoes where id=src)<>'2' then raise exception 'Parent quantities not reduced';end if;
 if (select dados#>>'{entries,fixture-line,quantity}' from cd_operacoes where id=child)<>'2' then raise exception 'Child quantities incorrect';end if;
 if (select dados#>>'{boxes,0,code}' from cd_operacoes where id=child)<>'FIX-REC-A' then raise exception 'Label identity changed';end if;
 if (select rota_local_sessao is not null or etapa<>'estoque_pronto' from cd_operacoes where id=child) then raise exception 'Recovery not awaiting collection';end if;
 if (select count(*) from cd_operacoes o,jsonb_array_elements(o.dados->'boxes') b where b->>'code'='FIX-REC-A')<>1 then raise exception 'Duplicate QR';end if;
 if cd_isolar_caixa_abastecimento(ev)<>child then raise exception 'Recovery is not idempotent';end if;
 -- Single-box case keeps the same operation instead of manufacturing another store card.
 src:=gen_random_uuid();ev:=gen_random_uuid();
 d:=jsonb_set(d,'{boxes}',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'code','FIX-REC-SINGLE','number',1,'status','closed','items',jsonb_build_object('fixture-line',4))));
 select * into fixture from jsonb_populate_record(null::cd_operacoes,to_jsonb(seed)||jsonb_build_object('id',src,'vm_id',nextval('cd_simulacao_vm_seq'),'simulacao_request',gen_random_uuid(),'dados',d,'etapa','estoque_pronto'));
 insert into cd_operacoes select fixture.*;
 insert into cd_ocorrencias(id,operacao_id,tipo,caixa,motivo,registrado_por,dados)
 values(ev,src,'fora_rota','FIX-REC-SINGLE','Teste isolado caixa única',actor,jsonb_build_object('origem','App Abastecimento','pendencia_caixa',true,'local_encontrado_id',found_local));
 if (select operacao_id from cd_caixas_recuperacoes where ocorrencia_id=ev) is distinct from src then raise exception 'Single box duplicated operation';end if;
 if (select rota_local_sessao is not null or rota<>'' from cd_operacoes where id=src) then raise exception 'Old route retained';end if;
 if not (select aguardando_rota from cd_caixas_recuperacoes where ocorrencia_id=ev) then raise exception 'Missing reassign marker';end if;
end $$;
-- Test assigning a recovered box to an actual operational route, entirely rolled back.
do $$
declare rec cd_caixas_recuperacoes; o cd_operacoes; s cd_motorista_testes; sid uuid:=gen_random_uuid();
begin
 select * into rec from cd_caixas_recuperacoes where codigo='FIX-REC-SINGLE';
 select * into o from cd_operacoes where id=rec.operacao_id;
 select * into s from cd_motorista_testes limit 1;
 s.id:=sid;s.token_hash:=md5(sid::text);s.ativo:=true;s.expira_em:=now()+interval '7 days';
 s.rota:=s.rota||jsonb_build_object('id',gen_random_uuid(),'title','Recovery fixture','date',((now() at time zone 'America/Manaus')::date+1)::text,'routeOnly',true,
 'stops',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'status','pendente','vmLocationIds',jsonb_build_array(o.local_id::integer))));
 insert into cd_motorista_testes select s.*;
 perform cd_motorista_vincular_rota_local(o.id,sid,o.criado_por,o.revisao);
 if (select aguardando_rota from cd_caixas_recuperacoes where ocorrencia_id=rec.ocorrencia_id) then raise exception 'Recovery remains blocked after assigning new route';end if;
 if (select rota_local_sessao from cd_operacoes where id=o.id)<>sid then raise exception 'Route binding failed';end if;
 if (select rota_id from cd_caixas_pendencias where ocorrencia_id=rec.ocorrencia_id)<>sid then raise exception 'Pending-box history not updated';end if;
 if (select status from cd_ocorrencias where id=rec.ocorrencia_id)<>'resolvida' then raise exception 'Reprogramming did not resolve the issue';end if;
 if (select estado from cd_caixas_pendencias where ocorrencia_id=rec.ocorrencia_id)<>'resolvida' then raise exception 'Pending-box marker still open after reprogramming';end if;
 if not exists(select 1 from cd_ocorrencias_eventos where ocorrencia_id=rec.ocorrencia_id and acao='resolvida-por-reprogramacao' and ator=o.criado_por) then raise exception 'Manager decision not audited';end if;
 if exists(select 1 from cd_motorista_cargas where operacao_id=o.id) then raise exception 'Reprogramming fabricated physical collection';end if;
end $$;

rollback;
