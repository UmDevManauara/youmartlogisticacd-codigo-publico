-- A gestão aprova ou nega diretamente; somente o motorista precisa justificar o pedido.
CREATE OR REPLACE FUNCTION public.cd_motorista_decidir_saida(p_id uuid, p_gestor uuid, p_aprovar boolean, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r cd_motorista_saidas; s cd_motorista_testes; sid uuid;
begin
 select sessao_id into sid from cd_motorista_saidas where id=p_id;
 select * into s from cd_motorista_testes where id=sid for update;
 if not found or not s.ativo or s.expira_em<now() then raise exception 'Rota indisponível'; end if;
 select * into r from cd_motorista_saidas where id=p_id for update;
 if not found or r.status<>'pendente' then raise exception 'Solicitação já decidida'; end if;
 if r.manifesto<>cd_motorista_manifesto(r.sessao_id) then raise exception 'A coleta mudou. Solicite uma nova liberação'; end if;
 if length(coalesce(p_motivo,''))>1000 then raise exception 'Observação da decisão muito longa'; end if;
 update cd_motorista_saidas set status=case when p_aprovar then 'aprovado' else 'recusado' end,
 decidido_por=p_gestor,decisao=coalesce(nullif(trim(p_motivo),''),case when p_aprovar then 'Saída autorizada pela gestão.' else 'Saída não autorizada pela gestão.' end),decidido_em=now() where id=p_id;
end $function$;
