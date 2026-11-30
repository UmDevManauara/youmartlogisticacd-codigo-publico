-- Real VM separation operations, with only transport/route isolated from Geral.
alter table public.cd_operacoes add column if not exists rota_local_sessao uuid references public.cd_motorista_testes(id);

create or replace function public.cd_motorista_criar_rota_local(p_gestor uuid,p_hash text,p_nome text,p_data date,p_motorista jsonb,p_local jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid();stop uuid:=gen_random_uuid();r jsonb;
begin
 if p_local->>'id'<>'c2deb727-6a55-45f5-a295-30099bb82c1a' or jsonb_array_length(coalesce(p_local->'vmLocationIds','[]'))=0 then raise exception 'Selecione Youmart CD com vínculo VM válido'; end if;
 if length(trim(p_nome))<2 or length(p_nome)>100 or length(p_hash)<>64 then raise exception 'Cadastro inválido'; end if;
 if p_data<(now() at time zone 'America/Manaus')::date-14 or p_data>(now() at time zone 'America/Manaus')::date+90 then raise exception 'Dia da rota inválido'; end if;
 perform pg_advisory_xact_lock(hashtext('local-route-'||p_data::text||'-'||(p_motorista->>'userId')));
 if exists(select 1 from cd_motorista_testes where ativo and rota->>'routeOnly'='true' and rota->>'date'=p_data::text and rota->>'sourceDriverUserId'=p_motorista->>'userId' and rota#>>'{stops,0,status}'<>'concluida') then raise exception 'Este motorista já possui uma rota local em andamento neste dia'; end if;
 r:=jsonb_build_object('date',p_data,'testSessionId',s,'testMode',true,'routeOnly',true,'title',trim(p_nome),'sourceDriverUserId',p_motorista->>'userId',
 'driver',jsonb_build_object('id',driver,'userId',actor,'name',p_motorista->>'name','plate',p_motorista->>'plate'),
 'stops',jsonb_build_array(jsonb_build_object('id',stop,'routeId',s,'storeUuid',p_local->>'id','storeId',p_local->>'storeId','name',p_local->>'name','address',p_local->>'address',
 'latitude',p_local->'latitude','longitude',p_local->'longitude','status','pendente','checkin',null,'checkout',null,'vmLocationIds',p_local->'vmLocationIds')));
 insert into cd_motorista_testes(id,token_hash,gestor_id,ator_id,rota,expira_em) values(s,p_hash,p_gestor,actor,r,greatest(now()+interval '7 days',(p_data+7)::timestamptz));
 return jsonb_build_object('sessionId',s,'route',r);
end $$;
revoke all on function public.cd_motorista_criar_rota_local(uuid,text,text,date,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.cd_motorista_criar_rota_local(uuid,text,text,date,jsonb,jsonb) to service_role;

create or replace function public.cd_motorista_vincular_rota_local(p_op uuid,p_sessao uuid,p_gestor uuid,p_revisao integer)
returns void language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;s cd_motorista_testes; origem uuid;
begin
 select rota_local_sessao into origem from cd_operacoes where id=p_op;
 perform 1 from cd_motorista_testes where id in (origem,p_sessao) order by id for update;
 select * into o from cd_operacoes where id=p_op for update;
 if not found or o.teste then raise exception 'Selecione uma separação real'; end if;
 if o.rota_local_sessao is distinct from origem then raise exception 'A rota foi alterada. Atualize antes de vincular'; end if;
 if o.revisao<>p_revisao then raise exception 'A separação foi atualizada. Atualize antes de vincular'; end if;
 if o.etapa not in ('separacao','estoque_pronto') or exists(select 1 from cd_motorista_cargas where operacao_id=p_op) then raise exception 'Não é possível alterar a rota depois da primeira caixa coletada'; end if;
 if p_sessao is null then
   if o.rota_local_sessao is null then raise exception 'Esta separação não possui rota local'; end if;
   update cd_operacoes set rota_local_sessao=null,rota='',revisao=revisao+1,atualizado_em=now() where id=p_op;
 else
   select * into s from cd_motorista_testes where id=p_sessao for update;
   if not found or not s.ativo or s.expira_em<now() or s.rota->>'routeOnly'<>'true' then raise exception 'Rota local indisponível'; end if;
   if s.rota#>>'{stops,0,status}'='concluida' then raise exception 'Esta rota já foi concluída'; end if;
   if not exists(select 1 from jsonb_array_elements_text(s.rota#>'{stops,0,vmLocationIds}') v(value) where v.value=o.local_id) then raise exception 'A loja desta separação não pertence à rota'; end if;
   if trim(o.rota)<>'' and o.rota_local_sessao is null then raise exception 'Esta separação já possui uma rota. Revise o vínculo atual'; end if;
   update cd_operacoes set rota_local_sessao=s.id,rota=s.rota->>'title',revisao=revisao+1,atualizado_em=now() where id=p_op;
 end if;
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_op,p_gestor,'rota-local',jsonb_build_object('rota',p_sessao,'motivo','Rota local: separação real no VM; chegada e entrega não são enviadas ao Geral'));
end $$;
revoke all on function public.cd_motorista_vincular_rota_local(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.cd_motorista_vincular_rota_local(uuid,uuid,uuid,integer) to service_role;
