begin;
do $$
declare vm bigint:=9000000000000+nextval('cd_motorista_test_vm_seq');u uuid:=gen_random_uuid();o uuid;j jsonb;d jsonb;blocked boolean;
begin
 d:=jsonb_build_object('id',vm::text,'storeId',899999997,'store','Fixture cancelamento','machine','VM','route','','category','Teste','createdAt',now(),'status','pending','products',jsonb_build_array(jsonb_build_object('id','1','name','Palitos','requested',2)),'entries','{}'::jsonb,'boxes','[]'::jsonb,'packs','[]'::jsonb);
 j:=cd_cancelamento_iniciar(vm,u,'Gestor','Teste de cancelamento','{"machine_id":10,"installation_id":20}',d,'{}');
 o:=(j#>>'{job,operacao_id}')::uuid;
 if not (j->>'fresh')::boolean then raise exception 'first intent not claimed';end if;
 if (cd_cancelamento_iniciar(vm,u,'Gestor','Outro motivo','{}',d,'{}')->>'fresh')::boolean then raise exception 'duplicate cancellation claim';end if;
 blocked:=false;begin update cd_operacoes set dados=jsonb_set(dados,'{status}','"in_separation"') where id=o;exception when others then if sqlerrm not like 'Cancelamento%' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'old PWA changed cancellation-pending operation';end if;
 blocked:=false;begin perform cd_sync_lock(o,gen_random_uuid());exception when others then if sqlerrm not like 'Cancelamento%' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'sync entered during cancellation';end if;
 blocked:=false;begin insert into cd_motorista_cargas(operacao_id,motorista_id,usuario_id,parada_id,rota_id,data_rota,previstas) values(o,u,u,u,u,current_date,'{}');exception when others then if sqlerrm not like 'Esta picklist possui cancelamento%' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'driver collected cancelled operation';end if;
 perform cd_cancelamento_resultado(vm,'incerto',1,'Resposta perdida');
 j:=cd_cancelamento_iniciar(vm,u,'Gestor','Nova confirmação explícita','{"machine_id":10,"installation_id":20}',d,'{}');
 if (j#>>'{job,tentativas}')::integer<>2 then raise exception 'explicit retry not audited';end if;
 perform cd_cancelamento_resultado(vm,'recusado',1,'Resposta antiga');
 if (select estado from cd_picklist_cancelamentos where vm_id=vm)<>'enviando' then raise exception 'stale result overwrote newer request';end if;
 perform cd_cancelamento_resultado(vm,'confirmado',2);
 perform cd_registrar_estado_vm(o,vm,'missing',now()+interval '1 second');
 if (select status from cd_vm_estados where operacao_id=o)<>'cancelled' then raise exception '404 erased known cancellation';end if;
 if (select dados from cd_operacoes where id=o)<>d then raise exception 'cancellation changed stock or product counts';end if;
 if not exists(select 1 from cd_eventos where operacao_id=o and acao='cancelamento-confirmado' and detalhes->>'gestor'='Gestor') then raise exception 'missing cancellation audit';end if;
 if has_table_privilege('authenticated','cd_picklist_cancelamentos','SELECT') or has_function_privilege('authenticated','cd_cancelamento_iniciar(bigint,uuid,text,text,jsonb,jsonb,jsonb)','EXECUTE') then raise exception 'cancellation accessible without manager server';end if;
 -- An already transported operation cannot be cancelled, even by an old client.
 vm:=vm+1;d:=jsonb_set(d,'{id}',to_jsonb(vm::text));
 insert into cd_operacoes(vm_id,local_id,local_nome,data_rota,etapa,dados,original,criado_por) values(vm,'899999997','Fixture',current_date,'coletado',d,'{}',u);
 blocked:=false;begin perform cd_cancelamento_iniciar(vm,u,'Gestor','Cancelar depois da coleta','{}',d,'{}');exception when others then if sqlerrm not like 'Mercadoria já coletada%' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'transported operation cancelled';end if;
end $$;
rollback;
