begin;
do $$
declare f jsonb;s uuid;a uuid;d uuid;st uuid;op uuid:=gen_random_uuid();old_op uuid:=gen_random_uuid();cancel_op uuid:=gen_random_uuid();missing_op uuid:=gen_random_uuid();waiting uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid();day date:=(now() at time zone 'America/Manaus')::date;e jsonb;original_box jsonb;
begin
 f:=cd_motorista_criar_rota_local(g,encode(sha256(gen_random_bytes(32)),'hex'),'Fixture manifesto ativo',day,
  jsonb_build_object('userId',gen_random_uuid(),'name','Motorista fixture','plate','TESTE'),
  '{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD","vmLocationIds":[182548]}');
 s:=(f->>'sessionId')::uuid;a:=(f#>>'{route,driver,userId}')::uuid;d:=(f#>>'{route,driver,id}')::uuid;st:=(f#>>'{route,stops,0,id}')::uuid;
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,rota_local_sessao)
 values(op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD',day,'estoque_pronto','{"status":"separated","boxes":[{"code":"CURRENT","status":"closed"}]}','{}',g,s),
 (old_op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD',day-3,'estoque_pronto','{"status":"separated","boxes":[{"code":"HISTORY","status":"closed"}]}','{}',g,s),
 (cancel_op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD',day,'separacao','{"status":"pending","boxes":[]}','{}',g,s),
 (missing_op,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD',day,'estoque_pronto','{"status":"separated","boxes":[{"code":"MISSING","status":"closed"}]}','{}',g,s);
 select dados into original_box from cd_operacoes where id=old_op;
 perform cd_registrar_estado_vm(old_op,(select vm_id from cd_operacoes where id=old_op),'applied',clock_timestamp());
 perform cd_registrar_estado_vm(cancel_op,(select vm_id from cd_operacoes where id=cancel_op),'cancelled',clock_timestamp());
 perform cd_registrar_estado_vm(missing_op,(select vm_id from cd_operacoes where id=missing_op),'missing',clock_timestamp());
 e:=cd_motorista_saida_estado(s);
 if (e->>'expected')::int<>1 or (e->>'missing')::int<>1 or jsonb_array_length(e->'manifest')<>1 then raise exception 'Historical VM orders inflated the manifest';end if;
 perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'load','CURRENT',clock_timestamp(),'{}');
 e:=cd_motorista_saida_estado(s);
 if not (e->>'complete')::boolean or (e->>'expected')::int<>1 or (e->>'missing')::int<>0 then raise exception 'Real collected box still blocked by history';end if;
 -- A real pending separation must still block departure until actually resolved.
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por,rota_local_sessao)
 values(waiting,9000000000000+nextval('cd_motorista_test_vm_seq'),'182548','CD',day,'separacao','{"status":"pending","boxes":[]}','{}',g,s);
 if (cd_motorista_saida_estado(s)->>'complete')::boolean then raise exception 'Unready active separation was ignored';end if;
 perform cd_registrar_estado_vm(waiting,(select vm_id from cd_operacoes where id=waiting),'cancelled',clock_timestamp());
 -- A remote change after physical collection must not hide the cargo.
 perform cd_registrar_estado_vm(op,(select vm_id from cd_operacoes where id=op),'applied',clock_timestamp());
 if not exists(select 1 from cd_motorista_operacoes_da_carga(s) where id=op) then raise exception 'Physical cargo disappeared after external VM application';end if;
 perform cd_registrar_estado_vm(op,(select vm_id from cd_operacoes where id=op),'open',clock_timestamp());
 perform cd_motorista_iniciar_trajeto(s,a,gen_random_uuid(),clock_timestamp());
 perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'arrival','',clock_timestamp(),'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'unload','CURRENT',clock_timestamp(),'{}');
 perform cd_motorista_registrar(op,gen_random_uuid(),a,d,st,s,day,'deliver','',clock_timestamp(),'{}');
 if cd_rota_lojas_pendentes(s)<>0 then raise exception 'Historical orders blocked final route closure';end if;
 e:=cd_rota_encerrar(s,a,'');
 if e#>>'{encerramento,status}'<>'concluida' then raise exception 'Could not close delivered route';end if;
 if (select dados from cd_operacoes where id=old_op)<>original_box then raise exception 'Historical box was changed';end if;
 if exists(select 1 from cd_motorista_cargas where operacao_id in (old_op,cancel_op,missing_op,waiting)) then raise exception 'Invented collection for an old order';end if;
 if has_function_privilege('authenticated','cd_motorista_operacoes_da_carga(uuid)','EXECUTE') then raise exception 'Private manifest exposed';end if;
end $$;
rollback;
