begin;
do $$
declare src jsonb; dst jsonb; a uuid; s uuid; target uuid; actor uuid; driver uuid; stop uuid;
 op uuid:=gen_random_uuid(); leftover uuid:=gen_random_uuid(); loaded uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); req jsonb;
 revision integer; blocked boolean:=false; expected_payload jsonb:='{"status":"separated","boxes":[{"code":"PENDING-TEST","status":"closed"}]}';
 d date:=(now() at time zone 'America/Manaus')::date;
begin
 src:=cd_motorista_criar_rota_local(manager,encode(sha256(gen_random_bytes(32)),'hex'),'Rota anterior teste',d-1,
   jsonb_build_object('userId',gen_random_uuid(),'name','Motorista teste','plate','TEST'),
   '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","vmLocationIds":[182548]}');
 dst:=cd_motorista_criar_rota_local(manager,encode(sha256(gen_random_bytes(32)),'hex'),'Rota hoje teste',d,
   jsonb_build_object('userId',gen_random_uuid(),'name','Motorista destino','plate','TEST'),
   '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","vmLocationIds":[182548]}');
 s:=(src->>'sessionId')::uuid; target:=(dst->>'sessionId')::uuid;
 actor:=(src#>>'{route,driver,userId}')::uuid; driver:=(src#>>'{route,driver,id}')::uuid; stop:=(src#>>'{route,stops,0,id}')::uuid;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por)
 values(op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','Youmart CD',d-1,'estoque_pronto',expected_payload,'{}',manager),
 (loaded,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','Youmart CD',d-1,'estoque_pronto','{"status":"separated","boxes":[{"code":"CARRIED-TEST","status":"closed"}]}','{}',manager),
 (leftover,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','Youmart CD',d-1,'estoque_pronto','{"status":"separated","boxes":[{"code":"LEFTOVER-TEST","status":"closed"}]}','{}',manager);
 perform cd_motorista_vincular_rota_local(op,s,manager,0);
 perform cd_motorista_vincular_rota_local(loaded,s,manager,0);
 perform cd_motorista_vincular_rota_local(leftover,s,manager,0);
 perform cd_motorista_registrar(loaded,gen_random_uuid(),actor,driver,stop,s,d-1,'load','CARRIED-TEST',now(),'{}');
 req:=cd_motorista_solicitar_saida(s,actor,'Uma caixa ficará no CD para amanhã');
 perform cd_motorista_decidir_saida((req#>>'{request,id}')::uuid,manager,true,'Saída parcial autorizada para teste');
 perform cd_motorista_iniciar_trajeto(s,actor,gen_random_uuid(),now());
 select revisao into revision from cd_operacoes where id=op;
 perform cd_motorista_vincular_rota_local(op,target,manager,revision);
 if not exists(select 1 from cd_operacoes where id=op and rota_local_sessao=target and data_rota=d-1 and dados=expected_payload) then raise exception 'Uncollected reprogramming lost original operation'; end if;
 if not exists(select 1 from cd_motorista_cargas where operacao_id=loaded and teste_sessao=s and saiu_em is not null) then raise exception 'Carried cargo changed'; end if;
 select revisao into revision from cd_operacoes where id=loaded;
 begin perform cd_motorista_vincular_rota_local(loaded,target,manager,revision); exception when others then blocked:=true; end;
 if not blocked then raise exception 'Carried cargo reassigned without transfer'; end if;
 if not exists(select 1 from cd_eventos where operacao_id=op and acao='rota-local' and detalhes->>'rota'=target::text) then raise exception 'Reprogramming audit missing'; end if;
 actor:=(dst#>>'{route,driver,userId}')::uuid; driver:=(dst#>>'{route,driver,id}')::uuid; stop:=(dst#>>'{route,stops,0,id}')::uuid;
 perform cd_motorista_registrar(op,gen_random_uuid(),actor,driver,stop,target,d,'load','PENDING-TEST',now(),'{}');
 perform cd_motorista_iniciar_trajeto(target,actor,gen_random_uuid(),now());
 select revisao into revision from cd_operacoes where id=leftover;
 blocked:=false;
 begin perform cd_motorista_vincular_rota_local(leftover,target,manager,revision); exception when others then blocked:=true; end;
 if not blocked then raise exception 'Cargo added to a departed target'; end if;
end $$;
rollback;
