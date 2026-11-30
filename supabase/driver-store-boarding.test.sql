begin;
do $$
declare f jsonb;s uuid;a uuid;d uuid;st uuid;op uuid:=gen_random_uuid();op2 uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid();day date:=(now() at time zone 'America/Manaus')::date;m jsonb;n integer;
begin
 f:=cd_motorista_criar_rota_local(g,encode(sha256(gen_random_bytes(32)),'hex'),'Fixture embarque loja',day,
 jsonb_build_object('userId',gen_random_uuid(),'name','Motorista fixture','plate','TESTE'),
 '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","vmLocationIds":[182548]}');
 s:=(f->>'sessionId')::uuid;a:=(f#>>'{route,driver,userId}')::uuid;d:=(f#>>'{route,driver,id}')::uuid;st:=(f#>>'{route,stops,0,id}')::uuid;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,rota_local_sessao)
 values(op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD',day,'estoque_pronto',
 '{"status":"separated","boxes":[{"code":"BOARD-1","status":"closed"},{"code":"BOARD-2","status":"closed"}]}','{}',g,s),
 (op2,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD',day,'estoque_pronto',
 '{"status":"separated","boxes":[{"code":"BOARD-3","status":"closed"}]}','{}',g,s);
 m:=jsonb_build_array(jsonb_build_object('id',op,'codes',jsonb_build_array('BOARD-2','BOARD-1')),jsonb_build_object('id',op2,'codes',jsonb_build_array('BOARD-3')));
 begin
   perform cd_motorista_embarcar_loja(s,a,d,st,s,day,gen_random_uuid(),clock_timestamp(),m-0);
   raise exception 'TEST: accepted stale manifest';
 exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
 if exists(select 1 from cd_motorista_cargas where teste_sessao=s) then raise exception 'Stale manifest recorded cargo';end if;
 -- Last order invalid: the first order must roll back as well.
 update cd_operacoes set dados=jsonb_set(dados,'{packs}','[{"quantity":1}]') where id=op2;
 begin
   perform cd_motorista_embarcar_loja(s,a,d,st,s,day,gen_random_uuid(),clock_timestamp(),m);
   raise exception 'TEST: accepted unlabelled packs';
 exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
 if exists(select 1 from cd_motorista_cargas where teste_sessao=s) then raise exception 'Partial boarding escaped rollback';end if;
 update cd_operacoes set dados=dados-'packs' where id=op2;
 perform cd_motorista_embarcar_loja(s,a,d,st,s,day,gen_random_uuid(),clock_timestamp(),m);
 if not (cd_motorista_saida_estado(s)->>'complete')::boolean then raise exception 'Store boarding did not complete manifest';end if;
 select count(*) into n from cd_motorista_eventos where operacao_id in(op,op2) and acao='load';
 if n<>3 then raise exception 'Wrong collection events';end if;
 perform cd_motorista_embarcar_loja(s,a,d,st,s,day,gen_random_uuid(),clock_timestamp(),m);
 if (select count(*) from cd_motorista_eventos where operacao_id in(op,op2) and acao='load')<>n then raise exception 'Duplicate boarding';end if;
 perform cd_motorista_iniciar_trajeto(s,a,gen_random_uuid(),clock_timestamp());
 begin
   perform cd_motorista_embarcar_loja(s,a,d,st,s,day,gen_random_uuid(),clock_timestamp(),m);
   raise exception 'TEST: boarding after departure';
 exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
 perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'arrival','',clock_timestamp(),'{}');
 begin
   perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'unload','WRONG',clock_timestamp(),'{}');
   raise exception 'TEST: accepted wrong unloading box';
 exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
 begin
   perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'deliver','',clock_timestamp(),'{}');
   raise exception 'TEST: delivered without QR scans';
 exception when others then if sqlerrm like 'TEST:%' then raise;end if;end;
 if has_function_privilege('authenticated','cd_motorista_embarcar_loja(uuid,uuid,uuid,uuid,uuid,date,uuid,timestamptz,jsonb)','EXECUTE') then raise exception 'Boarding exposed';end if;
end $$;
rollback;
