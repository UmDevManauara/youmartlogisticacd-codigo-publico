-- Save the first device position without overwriting the manager's treatment data.
create or replace function cd_ocorrencia_localizacao(p_id uuid,p_ator uuid,p_position jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare r cd_ocorrencias;
begin
 select * into r from cd_ocorrencias where id=p_id for update;
 if not found or r.registrado_por<>p_ator then raise exception 'Ocorrência indisponível';end if;
 if r.dados ? 'position' then return;end if;
 update cd_ocorrencias set dados=jsonb_set(dados,'{position}',p_position) where id=p_id;
end $$;
revoke all on function cd_ocorrencia_localizacao(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function cd_ocorrencia_localizacao(uuid,uuid,jsonb) to service_role;
