begin;
do $$
declare u uuid:=gen_random_uuid();l uuid:=gen_random_uuid();w uuid:=gen_random_uuid();o uuid:=gen_random_uuid();e uuid;before_data jsonb;recorded integer;
begin
 insert into equipe_operacao_cd(user_id,nome,email,perfil,criado_por) values(u,'Fixture erros',u::text||'@test.invalid','repositor',u);
 insert into cd_locais(id,vm_location_id,nome)values(l,899999998,'Fixture erros');
 insert into cd_weekly_routes(id,tipo,responsavel_id,semana_inicio,created_by)values(w,'repositor',u,date_trunc('week',now() at time zone 'America/Manaus')::date,u);
 insert into cd_route_stops(route_id,store_id,dia_semana,ordem)values(w,l,extract(dow from now() at time zone 'America/Manaus'),1);
 insert into cd_operacoes(id,vm_id,local_id,local_nome,data_rota,etapa,dados,original,sync,responsavel,criado_por,pronto_em)
 values(o,9000000000000+nextval('cd_motorista_test_vm_seq'),'899999998','Fixture erros',(now() at time zone 'America/Manaus')::date,'estoque_pronto',
 '{"status":"separated","products":[{"id":"line","name":"Produto teste","vmProductId":123,"requested":3}],"entries":{"line":{"quantity":2,"confirmed":true}},"boxes":[{"code":"ERR-1","status":"closed","items":{"line":2}}]}','{}','{}',u,u,now());
 perform cd_erro_separacao_registrar(o);
 if exists(select 1 from cd_erros_operacionais where operacao_id=o) then raise exception 'unconfirmed draft became operational error';end if;
 update cd_operacoes set sync='{"status":"confirmed","vmState":"separated"}' where id=o;
 perform cd_erro_separacao_registrar(o);perform cd_erro_separacao_registrar(o);
 if (select count(*) from cd_erros_operacionais where operacao_id=o and origem='separacao')<>1 then raise exception 'separation history duplicated';end if;
 update cd_operacoes set etapa='entregue' where id=o;
 perform cd_abastecimento_conferir(u,o,'ERR-1','{"line":1}',true,0);
 perform cd_abastecimento_conferir(u,o,'ERR-1','{"line":1}',true,1);
 if (select count(*) from cd_erros_operacionais where operacao_id=o)<>2 then raise exception 'stage histories mixed or duplicate error after recount';end if;
 select id into e from cd_erros_operacionais where operacao_id=o and origem='abastecimento_visita';
 if (select count(*) from cd_erros_operacionais_eventos where erro_id=e)<>1 then raise exception 'same count inflated history';end if;
 before_data:=(select dados from cd_operacoes where id=o);
 perform cd_erro_operacional_decidir(e,u,'manager@test.invalid','resolvido','transporte',null,'Causa revisada pelo gestor');
 if (select dados from cd_operacoes where id=o)<>before_data then raise exception 'management analysis changed physical counts';end if;
 perform cd_abastecimento_conferir(u,o,'ERR-1','{"line":2}',false,2);
 if (select conferido_inicial from cd_erros_operacionais where id=e)<>1 or (select conferido_atual from cd_erros_operacionais where id=e)<>2 then raise exception 'recount erased original evidence';end if;
 if (select count(*) from cd_erros_operacionais where operacao_id=o)<>2 then raise exception 'recount inflated error quantity';end if;
 if has_table_privilege('authenticated','cd_erros_operacionais','SELECT') or has_function_privilege('authenticated','cd_erro_operacional_decidir(uuid,uuid,text,text,text,uuid,text)','EXECUTE') then raise exception 'operational reports exposed';end if;
end $$;
rollback;
