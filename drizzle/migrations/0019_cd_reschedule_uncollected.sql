-- Managers may reprogram an untouched order left behind on an older truck route.
-- A collected box always requires the existing authorized return/transfer workflow.
create or replace function public.cd_motorista_travar_vinculo()
returns trigger language plpgsql security definer set search_path=public as $$
declare source_day date; target_day date;
begin
 if new.rota_local_sessao is distinct from old.rota_local_sessao then
  perform 1 from cd_motorista_testes where id in (old.rota_local_sessao,new.rota_local_sessao) order by id for update;
  if exists(select 1 from cd_rotas_encerramentos where sessao_id=new.rota_local_sessao) then raise exception 'Rota encerrada. A gestão precisa reabrir antes de adicionar cargas'; end if;
  select (rota->>'date')::date into source_day from cd_motorista_testes where id=old.rota_local_sessao;
  select (rota->>'date')::date into target_day from cd_motorista_testes where id=new.rota_local_sessao;
  if source_day < target_day and source_day < (now() at time zone 'America/Manaus')::date
    and old.etapa in ('separacao','estoque_pronto')
    and not exists(select 1 from cd_motorista_cargas where operacao_id=old.id)
    and not exists(select 1 from cd_motorista_cargas where teste_sessao=new.rota_local_sessao and saiu_em is not null)
    and not exists(select 1 from cd_ocorrencias where sessao_id=new.rota_local_sessao and tipo='transferencia' and status='resolvida') then
   return new;
  end if;
  if exists(select 1 from cd_motorista_cargas where teste_sessao in (old.rota_local_sessao,new.rota_local_sessao) and saiu_em is not null)
   and not exists(select 1 from cd_ocorrencias where operacao_id=new.id and tipo='transferencia' and status='resolvida' and sessao_id=old.rota_local_sessao and destino_sessao=new.rota_local_sessao) then
   raise exception 'Trajeto iniciado. Solicite transferência autorizada';
  end if;
 end if;
 return new;
end $$;
