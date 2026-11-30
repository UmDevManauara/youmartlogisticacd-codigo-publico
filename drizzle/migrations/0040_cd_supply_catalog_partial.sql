-- Barcode metadata only: no stock, PAR or expected quantities are sent to operators.
create table public.cd_abastecimento_catalogos (
 id uuid primary key default gen_random_uuid(), local_id uuid not null references cd_locais(id),
 produtos jsonb not null, criado_em timestamptz not null default now(),
 expira_em timestamptz not null default now()+interval '24 hours'
);
create index on cd_abastecimento_catalogos(local_id,criado_em desc);
alter table cd_abastecimento_catalogos enable row level security;
revoke all on cd_abastecimento_catalogos from public,anon,authenticated;
grant select,insert,delete on cd_abastecimento_catalogos to service_role;

-- Offline drafts carry the revision seen on the phone. Check it under the
-- same operation lock used by counting, so another device cannot be overwritten.
create function public.cd_abastecimento_validar_produto_versao(p_id uuid,p_user uuid,p_op uuid,p_codigo text,p_produto bigint,p_nome text,p_barcode text,p_adicionar boolean,p_revisao integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;b jsonb;line text;r cd_abastecimento_itens;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select value into b from jsonb_array_elements(cd_abastecimento_manifesto(p_op)) where value->>'code'=p_codigo;
 select p->>'id' into line from jsonb_array_elements(o.dados->'products') p where (p->>'vmProductId')::bigint=p_produto and b->'items' ? (p->>'id') limit 1;
 line:=coalesce(line,'extra:'||p_produto);
 select * into r from cd_abastecimento_itens where operacao_id=p_op and codigo=p_codigo and linha_id=line;
 if p_revisao is not null and coalesce(r.revisao,0)<>p_revisao and r.ultima_validacao is distinct from p_id then raise exception 'A contagem deste produto foi atualizada. Sincronize e revise antes de salvar';end if;
 return cd_abastecimento_validar_produto(p_id,p_user,p_op,p_codigo,p_produto,p_nome,p_barcode,p_adicionar);
end $$;
revoke all on function public.cd_abastecimento_validar_produto_versao(uuid,uuid,uuid,text,bigint,text,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.cd_abastecimento_validar_produto_versao(uuid,uuid,uuid,text,bigint,text,text,boolean,integer) to service_role;

alter table cd_abastecimento_extras add column nao_conferido boolean not null default false;
alter table cd_abastecimento_caixas add column nao_conferidos jsonb not null default '[]';
do $$ declare definition text; begin
 select pg_get_functiondef('cd_abastecimento_contar_produto(uuid,uuid,integer,boolean)'::regprocedure) into definition;
 definition:=replace(definition,'set quantidade=p_quantidade,aceito=true','set quantidade=p_quantidade,aceito=true,nao_conferido=false');
 execute definition;
end $$;

create function public.cd_abastecimento_fechar_caixa_parcial(p_user uuid,p_op uuid,p_codigo text,p_revisao integer,p_ciente boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;b jsonb;k text;counts jsonb:='{}';missing jsonb:='[]';r cd_abastecimento_itens;result jsonb;oldcheck cd_abastecimento_caixas;l uuid;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select id into l from cd_locais where vm_location_id::text=o.local_id;
 if not cd_abastecimento_autorizado(p_user,l) then raise exception 'Loja fora da sua rota';end if;
 select value into b from jsonb_array_elements(cd_abastecimento_manifesto(p_op)) where value->>'code'=p_codigo;
 if b is null then raise exception 'Caixa indisponível';end if;
 if not exists(select 1 from cd_abastecimento_recebimentos where operacao_id=p_op and codigo=p_codigo and manifesto=b) then raise exception 'Valide a etiqueta desta caixa na loja primeiro';end if;
 for k in select jsonb_object_keys(b->'items') loop
  select * into r from cd_abastecimento_itens where operacao_id=p_op and codigo=p_codigo and linha_id=k;
  if not found then
   if not p_ciente then raise exception 'Confirme os produtos não conferidos antes de concluir';end if;
   missing:=missing||jsonb_build_array(k);
   counts:=jsonb_set(counts,array[k],'0');
  else counts:=jsonb_set(counts,array[k],to_jsonb(r.quantidade));end if;
 end loop;
 for k in select 'extra:'||produto_id from cd_abastecimento_extras where operacao_id=p_op and codigo=p_codigo and (not aceito or nao_conferido) loop
  if not p_ciente then raise exception 'Confirme os produtos extras não conferidos antes de concluir';end if;
  missing:=missing||jsonb_build_array(k);
 end loop;
 select * into oldcheck from cd_abastecimento_caixas where operacao_id=p_op and codigo=p_codigo;
 if found and oldcheck.usuario_id=p_user and oldcheck.manifesto=b and oldcheck.contagens=counts and not exists(select 1 from cd_abastecimento_itens where operacao_id=p_op and codigo=p_codigo and confirmado_em>oldcheck.confirmado_em) then return jsonb_build_object('saved',true,'revision',oldcheck.revisao);end if;
 result:=cd_abastecimento_conferir(p_user,p_op,p_codigo,counts,true,p_revisao);
 if result->>'saved'='true' then
  update cd_abastecimento_caixas set nao_conferidos=missing where operacao_id=p_op and codigo=p_codigo;
  update cd_abastecimento_extras set aceito=true,quantidade=0,nao_conferido=true where operacao_id=p_op and codigo=p_codigo and not aceito;
 end if;
 if result->>'saved'='true' and jsonb_array_length(missing)>0 then
  insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) values(p_op,p_user,'concluir-sem-conferir',jsonb_build_object('codigo',p_codigo,'linhas_nao_conferidas',missing,'ciente',true));
  insert into cd_ocorrencias(id,operacao_id,tipo,caixa,motivo,registrado_por,dados) values(gen_random_uuid(),p_op,'divergencia',p_codigo,'Caixa concluída com produtos não conferidos',p_user,jsonb_build_object('origem','App Abastecimento','linhas_nao_conferidas',missing,'nao_aplicadas',true));
 end if;
 return jsonb_build_object('saved',result->'saved','revision',(select revisao from cd_abastecimento_caixas where operacao_id=p_op and codigo=p_codigo),'unverified',missing);
end $$;
revoke all on function public.cd_abastecimento_fechar_caixa_parcial(uuid,uuid,text,integer,boolean) from public,anon,authenticated;
grant execute on function public.cd_abastecimento_fechar_caixa_parcial(uuid,uuid,text,integer,boolean) to service_role;
