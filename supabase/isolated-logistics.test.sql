begin;
do $$
declare m equipe_operacao_cd;before_count integer;after_count integer;point cd_locais;new_point cd_locais;
begin
 if has_table_privilege('authenticated','cd_locais','UPDATE') then raise exception 'Location writes exposed'; end if;
 if has_function_privilege('authenticated','equipe_criar_perfil_com_dados(uuid,text,text,text,uuid,text,text,text,text)','EXECUTE') then raise exception 'Account creation exposed'; end if;
 select * into point from cd_locais where vm_location_id=182548;
 if not found then raise exception 'Local CD missing'; end if;
 perform cd_salvar_local(point.id,'Endereço de teste local',-3.10,-60.01,gen_random_uuid());
 select * into new_point from cd_locais where id=point.id;
 if new_point.endereco_completo<>'Endereço de teste local' or not exists(select 1 from cd_locais_eventos where local_id=point.id) then raise exception 'Local address/audit not saved'; end if;
 select * into m from equipe_operacao_cd where perfil='separador' limit 1;
 if found then
   select count(*) into before_count from equipe_operacao_cd_eventos where user_id=m.user_id;
   perform equipe_editar_perfil_com_dados(m.user_id,m.nome,m.perfil,m.user_id,'test@example.invalid','000000','','');
   select count(*) into after_count from equipe_operacao_cd_eventos where user_id=m.user_id;
   if after_count<>before_count+1 or not exists(select 1 from equipe_operacao_cd where user_id=m.user_id and telefone='000000') then raise exception 'Team metadata/audit not atomic'; end if;
 end if;
 begin
   perform equipe_criar_perfil_com_dados(gen_random_uuid(),'Teste','test@example.invalid','motorista',gen_random_uuid(),'test@example.invalid','','','');
   raise exception 'MISSING PLATE VALIDATION';
 exception when others then if SQLERRM='MISSING PLATE VALIDATION' then raise; end if; end;
end $$;
rollback;
select 'PASS: local locations/audit, team metadata/audit, plate validation and private grants' as result;
