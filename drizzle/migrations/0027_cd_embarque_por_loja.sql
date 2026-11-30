-- A single store confirmation atomically registers its exact displayed boxes.
-- Reuse the existing collection guards/events; unloading still requires each QR.
create or replace function cd_motorista_embarcar_loja(
 p_sessao uuid,p_actor uuid,p_driver uuid,p_stop uuid,p_route uuid,p_date date,
 p_comando uuid,p_em timestamptz,p_manifesto jsonb
) returns void language plpgsql security definer set search_path=public as $$
declare s cd_motorista_testes;st jsonb;o cd_operacoes;actual jsonb;provided jsonb;code text;
begin
 select * into s from cd_motorista_testes where id=p_sessao for update;
 if not found or not s.ativo or s.rota->>'date'<>p_date::text
 or s.rota#>>'{driver,id}'<>p_driver::text
 or coalesce(s.rota#>>'{driver,userId}','')<>p_actor::text then
   raise exception 'Rota indisponível para este motorista';end if;
 if p_date<>(now() at time zone 'America/Manaus')::date then
   raise exception 'Confirme o embarque na rota de hoje';end if;
 select value into st from jsonb_array_elements(s.rota->'stops')
 where value->>'id'=p_stop::text and value->>'routeId'=p_route::text;
 if st is null then raise exception 'Loja fora desta rota';end if;
 if exists(select 1 from cd_rotas_encerramentos where sessao_id=p_sessao)
 or exists(select 1 from cd_motorista_cargas where teste_sessao=p_sessao and saiu_em is not null) then
   raise exception 'Embarque encerrado; trajeto já iniciado ou rota encerrada';end if;
 -- Lock every eligible order before validating the manifest, including unready ones.
 perform 1 from cd_operacoes x where x.id in
 (select a.id from cd_motorista_operacoes_da_carga(p_sessao) a
 where exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds') v where v=a.local_id))
 order by x.id for update;
 select jsonb_agg(jsonb_build_object('id',a.id,'codes',coalesce(
   (select jsonb_agg(b->>'code' order by b->>'code')
    from jsonb_array_elements(coalesce(a.dados->'boxes','[]')) b where b->>'status'='closed'),'[]'::jsonb)) order by a.id)
 into actual from cd_motorista_operacoes_da_carga(p_sessao) a
 where exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds') v where v=a.local_id);
 select jsonb_agg(jsonb_build_object('id',x->>'id','codes',
   (select jsonb_agg(c order by c) from jsonb_array_elements_text(x->'codes') c)) order by x->>'id')
 into provided from jsonb_array_elements(p_manifesto) x;
 if actual is null or actual is distinct from provided then
   raise exception 'As caixas da loja mudaram. Atualize a rota e confira a lista antes de confirmar';end if;
 for o in select a.* from cd_motorista_operacoes_da_carga(p_sessao) a
 where exists(select 1 from jsonb_array_elements_text(st->'vmLocationIds') v where v=a.local_id)
 order by a.id loop
   if o.etapa not in ('estoque_pronto','coletado')
   or not exists(select 1 from jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b where b->>'status'='closed') then
     raise exception 'Aguarde todas as caixas da loja ficarem prontas';end if;
   if exists(select 1 from cd_vm_estados where operacao_id=o.id and status in ('applied','cancelled','missing')) then
     raise exception 'Pedido alterado no VM; solicite revisão à gestão';end if;
   if exists(select 1 from cd_motorista_cargas c where c.operacao_id=o.id and
     (c.usuario_id<>p_actor or c.motorista_id<>p_driver or c.parada_id<>p_stop or c.rota_id<>p_route)) then
     raise exception 'Carga vinculada a outro motorista ou parada';end if;
   for code in select b->>'code' from jsonb_array_elements(o.dados->'boxes') b where b->>'status'='closed' order by b->>'code' loop
     -- Repeated confirmations cannot create duplicate collection events.
     if not exists(select 1 from cd_motorista_cargas c where c.operacao_id=o.id and code=any(c.coletadas)) then
       perform cd_motorista_registrar(o.id,md5(p_comando::text||o.id::text||code)::uuid,
         p_actor,p_driver,p_stop,p_route,p_date,'load',code,p_em,
         jsonb_build_object('method','store-confirmation','commandId',p_comando));
     end if;
   end loop;
 end loop;
end $$;
revoke all on function cd_motorista_embarcar_loja(uuid,uuid,uuid,uuid,uuid,date,uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function cd_motorista_embarcar_loja(uuid,uuid,uuid,uuid,uuid,date,uuid,timestamptz,jsonb) to service_role;
