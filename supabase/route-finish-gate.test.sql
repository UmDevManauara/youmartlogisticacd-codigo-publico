begin;
do $$
declare f jsonb; s uuid; op uuid; a uuid; issue uuid:=gen_random_uuid(); blocked boolean:=false;
begin
 f:=cd_motorista_preparar_teste(gen_random_uuid(),encode(sha256(gen_random_bytes(32)),'hex'),'{"id":"c2deb727-6a55-45f5-a295-30099bb82c1a","storeId":"Youmart CD","name":"Youmart CD"}',(now() at time zone 'America/Manaus')::date);
 s:=(f->>'sessionId')::uuid; op:=(f->>'operationId')::uuid; a:=(f#>>'{route,driver,userId}')::uuid;
 if cd_rota_lojas_pendentes(s)<>1 then raise exception 'Pending store not counted'; end if;
 begin perform cd_rota_encerrar(s,a,'Tentativa antes de finalizar'); exception when others then blocked:=true; end;
 if not blocked then raise exception 'Unfinished route accepted'; end if;
 perform cd_ocorrencia_criar(gen_random_uuid(),s,op,a,'outro','','Ocorrência genérica não finaliza a visita','{}');
 if cd_rota_lojas_pendentes(s)<>1 then raise exception 'Generic incident closed store'; end if;
 perform cd_ocorrencia_criar(issue,s,op,a,'entrega_frustrada','','Loja fechada sem acesso para entrega','{}');
 if cd_rota_lojas_pendentes(s)<>0 then raise exception 'Failed delivery did not finish visit'; end if;
 if (cd_rota_encerrar(s,a,'Visita finalizada com loja fechada')->'encerramento'->>'status')<>'pendencias' then raise exception 'Incident responsibility lost'; end if;
 update cd_ocorrencias set status='recusada' where id=issue;
 if cd_rota_lojas_pendentes(s)<>1 then raise exception 'Rejected incident closed visit'; end if;
end $$;
rollback;
