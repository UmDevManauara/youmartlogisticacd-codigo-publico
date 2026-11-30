begin;
do $$
declare s uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid();
 stop uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid();
 e jsonb; rid uuid; t timestamptz:=now();
begin
 if has_function_privilege('authenticated','cd_motorista_decidir_saida(uuid,uuid,boolean,text)','execute') then raise exception 'RPC pública'; end if;
 insert into cd_motorista_testes(id,token_hash,gestor_id,ator_id,rota) values(s,s::text,actor,actor,
 jsonb_build_object('date',current_date,'driver',jsonb_build_object('id',driver),'stops',jsonb_build_array(jsonb_build_object('id',stop,'vmLocationIds',jsonb_build_array(123,456)))));
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,teste,teste_sessao)
 values(op,-90001,'123','Loja A',current_date,'estoque_pronto','{"boxes":[{"code":"A","status":"closed"},{"code":"B","status":"closed"}]}','{}',actor,true,s),
 (op2,-90002,'456','Loja B',current_date,'separacao','{"boxes":[]}','{}',actor,true,s);
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,s,current_date,'load','A',t,'{}');
 begin
  perform cd_motorista_solicitar_saida(s,gen_random_uuid(),'Quero a saída de outra pessoa'); raise exception 'BYPASS';
 exception when others then if sqlerrm='BYPASS' then raise; end if; end;
 -- Motivo por si só não autoriza; cliente antigo também fica bloqueado.
 begin
  perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,s,current_date,'depart','',t,'{"reason":"Quero sair assim mesmo"}');
  raise exception 'BYPASS';
 exception when others then if sqlerrm='BYPASS' then raise; end if; end;
 e:=cd_motorista_solicitar_saida(s,actor,'Caixas não disponíveis no CD'); rid:=(e#>>'{request,id}')::uuid;
 if (e->>'complete')::boolean or jsonb_array_length(e->'manifest')<>2 then raise exception 'Ignorou loja sem caixa pronta'; end if;
 begin
  perform cd_motorista_iniciar_trajeto(s,actor,gen_random_uuid(),t); raise exception 'BYPASS';
 exception when others then if sqlerrm='BYPASS' then raise; end if; end;
 perform cd_motorista_decidir_saida(rid,gen_random_uuid(),false,'Aguardar separação da outra loja');
 begin
  perform cd_motorista_iniciar_trajeto(s,actor,gen_random_uuid(),t); raise exception 'BYPASS';
 exception when others then if sqlerrm='BYPASS' then raise; end if; end;
 e:=cd_motorista_solicitar_saida(s,actor,'Nova solicitação de exceção'); rid:=(e#>>'{request,id}')::uuid;
 perform cd_motorista_decidir_saida(rid,gen_random_uuid(),true,'Autorizo levar apenas caixa A');
 -- Uma mudança depois da aprovação invalida a autorização.
 update cd_operacoes set dados='{"boxes":[{"code":"C","status":"closed"}]}',etapa='estoque_pronto' where id=op2;
 begin
  perform cd_motorista_iniciar_trajeto(s,actor,gen_random_uuid(),t); raise exception 'BYPASS';
 exception when others then if sqlerrm='BYPASS' then raise; end if; end;
 e:=cd_motorista_solicitar_saida(s,actor,'Caixas B e C ficam para depois'); rid:=(e#>>'{request,id}')::uuid;
 perform cd_motorista_decidir_saida(rid,gen_random_uuid(),true,'Aprovado conforme manifesto atual');
 perform cd_motorista_iniciar_trajeto(s,actor,gen_random_uuid(),t);
 -- Retry after a lost response cannot duplicate departure events.
 perform cd_motorista_iniciar_trajeto(s,actor,gen_random_uuid(),t);
 if (select count(*) from cd_motorista_eventos where operacao_id=op and acao='depart')<>1 then raise exception 'Duplicou saída'; end if;
 if (select saiu_em from cd_motorista_cargas where operacao_id=op) is null then raise exception 'Não iniciou'; end if;
 if exists(select 1 from cd_motorista_cargas where operacao_id=op2) then raise exception 'Carregou loja sem coleta'; end if;
 begin
  perform cd_motorista_registrar(op2,gen_random_uuid(),actor,driver,stop,s,current_date,'load','C',t,'{}'); raise exception 'BYPASS';
 exception when others then if sqlerrm='BYPASS' then raise; end if; end;
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,s,current_date,'arrival','',t,'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,s,current_date,'unload','A',t,'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,s,current_date,'deliver','',t,'{}');
 if not exists(select 1 from cd_motorista_cargas where operacao_id=op and entregue_em is not null and pendencia like 'Saída incompleta aprovada:%') then raise exception 'Entrega parcial não finalizou ou perdeu pendência'; end if;
end $$;
rollback;
select 'PASS: aprovação, recusa, escopo, manifesto alterado, trava cliente antigo, loja não pronta e entrega parcial' as result;
