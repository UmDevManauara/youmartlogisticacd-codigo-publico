-- Requires migration 0056. The test creates isolated real/simulation fixtures and rolls back all changes.
begin;
-- Requires a completed simulation with one outstanding extra. All effects are rolled back.
do $$
declare d record; actor uuid; ev uuid; fake bigint:=909090909090; failed boolean:=false; seed cd_operacoes; fixture cd_operacoes; opid uuid:=gen_random_uuid();realid uuid:=gen_random_uuid();realev uuid:=gen_random_uuid();
begin
 select * into d from cd_divergencias_estoque where simulacao and ajustado_em is null and tipo='extra' order by atualizado_em desc limit 1;
 if d.operacao_id is null then raise exception 'Missing completed divergent simulation fixture';end if;
 select registrado_por,id into actor,ev from cd_ocorrencias where operacao_id=d.operacao_id and tipo='divergencia' and dados->>'origem'='App Abastecimento' and status='aberta' limit 1;
 if ev is null then raise exception 'Missing open supply issue';end if;
 select * into seed from cd_operacoes where id=d.operacao_id;
 select * into fixture from jsonb_populate_record(null::cd_operacoes,to_jsonb(seed)||jsonb_build_object('id',opid,'vm_id',nextval('cd_simulacao_vm_seq'),'simulacao_request',gen_random_uuid(),'local_id','999999990','local_nome','Fixture isolated store','rota_local_sessao',null));
 insert into cd_operacoes select fixture.*;
 insert into cd_abastecimento_extras(operacao_id,codigo,produto_id,nome,barcode,usuario_id,quantidade,aceito)
 values(opid,d.caixa,d.produto_id,d.produto,'fixture-original',actor,d.conferido,true);
 select * into fixture from jsonb_populate_record(null::cd_operacoes,to_jsonb(fixture)||jsonb_build_object('id',realid,'vm_id',-9999999999,'simulacao',false,'simulacao_request',null));
 insert into cd_operacoes select fixture.*;
 insert into cd_abastecimento_extras(operacao_id,codigo,produto_id,nome,barcode,usuario_id,quantidade,aceito) values(realid,d.caixa,fake-1,'Real fixture','fixture-real',actor,1,true);
 insert into cd_ocorrencias(id,operacao_id,tipo,caixa,motivo,registrado_por,dados) values(realev,realid,'divergencia',d.caixa,'Real fixture remains untouched',actor,jsonb_build_object('origem','App Abastecimento'));
 d.operacao_id:=opid;d.local_id:='999999990';ev:=gen_random_uuid();
 insert into cd_ocorrencias(id,operacao_id,tipo,caixa,motivo,registrado_por,dados) values(ev,opid,'divergencia',d.caixa,'Teste isolado de divergência',actor,jsonb_build_object('origem','App Abastecimento'));

 insert into cd_abastecimento_extras(operacao_id,codigo,produto_id,nome,barcode,usuario_id,quantidade,aceito)
 values(d.operacao_id,d.caixa,fake,'Extra fixture','fixture',actor,1,true);
 begin
  update cd_ocorrencias set status='resolvida' where id=ev;
 exception when others then
  if sqlerrm like 'Trate todas%' then failed:=true;else raise;end if;
 end;
 if not failed then raise exception 'Manual resolution bypassed outstanding divergences';end if;
 perform cd_simulacao_ajustar_cd(d.operacao_id,d.caixa,d.linha,actor,'Teste de resolução parcial',999999999,1000,true,'Fixture');
 if (select status from cd_ocorrencias where id=ev)<>'aberta' then raise exception 'Shop resolved with another pending line';end if;
 perform cd_simulacao_ajustar_cd(d.operacao_id,d.caixa,'extra:'||fake,actor,'Teste de resolução total',999999999,1000,true,'Fixture');
 if exists(select 1 from cd_divergencias_estoque where local_id=d.local_id and simulacao and ajustado_em is null) then raise exception 'Fixture unexpectedly has other pending divergences';end if;
 if (select status from cd_ocorrencias where id=ev)<>'resolvida' then raise exception 'Shop not resolved after final adjustment';end if;
 if (select status from cd_ocorrencias where id=realev)<>'aberta' then raise exception 'Simulation resolved real occurrence';end if;
 if not exists(select 1 from cd_ocorrencias_eventos where ocorrencia_id=ev and acao='divergencias-loja-resolvidas') then raise exception 'No automatic resolution audit';end if;
end $$;

rollback;
