alter table cd_abastecimento_validacoes add column contagem_revisao integer not null default 0;
alter table cd_abastecimento_itens add column revisao integer not null default 1, add column ultima_validacao uuid;
create or replace function cd_abastecimento_validar_produto(p_id uuid,p_user uuid,p_op uuid,p_codigo text,p_produto bigint,p_nome text,p_barcode text,p_adicionar boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;b jsonb;l uuid;line text;v cd_abastecimento_validacoes;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select id into l from cd_locais where vm_location_id::text=o.local_id;
 if not cd_abastecimento_autorizado(p_user,l) then raise exception 'Loja fora da sua rota';end if;
 if o.etapa='abastecido' or exists(select 1 from cd_abastecimento_vm where operacao_id=p_op and estado in ('preparado','enviando','incerto','confirmado')) then raise exception 'Conferência encerrada ou em finalização';end if;
 select value into b from jsonb_array_elements(cd_abastecimento_manifesto(p_op)) where value->>'code'=p_codigo;
 if b is null or not exists(select 1 from cd_abastecimento_recebimentos where operacao_id=p_op and codigo=p_codigo and manifesto=b) then raise exception 'Valide a etiqueta desta caixa na loja primeiro';end if;
 select p->>'id' into line from jsonb_array_elements(o.dados->'products') p where (p->>'vmProductId')::bigint=p_produto and b->'items' ? (p->>'id') limit 1;
 if line is null then
  line:='extra:'||p_produto;
  if not exists(select 1 from cd_abastecimento_extras where operacao_id=p_op and codigo=p_codigo and produto_id=p_produto) and not p_adicionar then return jsonb_build_object('needsAddition',true);end if;
  if p_adicionar then
   insert into cd_abastecimento_extras(operacao_id,codigo,produto_id,nome,barcode,usuario_id)values(p_op,p_codigo,p_produto,p_nome,p_barcode,p_user) on conflict do nothing;
  end if;
 end if;
 select * into v from cd_abastecimento_validacoes where id=p_id;
 if found then
  if (v.operacao_id,v.codigo,v.linha_id,v.usuario_id,v.barcode) is distinct from (p_op,p_codigo,line,p_user,p_barcode) then raise exception 'Validação de outro produto';end if;
 else insert into cd_abastecimento_validacoes(id,operacao_id,codigo,linha_id,usuario_id,barcode,manifesto,contagem_revisao) values(p_id,p_op,p_codigo,line,p_user,p_barcode,b,coalesce((select revisao from cd_abastecimento_itens where operacao_id=p_op and codigo=p_codigo and linha_id=line),0));end if;
 return jsonb_build_object('ticket',p_id,'lineId',line,'extra',line like 'extra:%');
end $$;

-- A changed revision does not establish that a different device caused it.
do $$ declare definition text; begin
 select pg_get_functiondef('cd_abastecimento_conferir(uuid,uuid,text,jsonb,boolean,integer)'::regprocedure) into definition;
 definition:=replace(definition,'Conferência alterada em outro aparelho. Atualize antes de continuar','A conferência foi atualizada. Sincronize antes de continuar');
 execute definition;
end $$;

create or replace function cd_abastecimento_contar_produto(p_user uuid,p_ticket uuid,p_quantidade integer,p_aceitar boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v cd_abastecimento_validacoes;o cd_operacoes;l uuid;b jsonb;expected integer;diff boolean;
begin
 select operacao_id into v.operacao_id from cd_abastecimento_validacoes where id=p_ticket;
 select * into o from cd_operacoes where id=v.operacao_id for update;
 select * into v from cd_abastecimento_validacoes where id=p_ticket for update;
 if not found then raise exception 'Leia o produto novamente';end if;
 select id into l from cd_locais where vm_location_id::text=o.local_id;
 if v.usuario_id is distinct from p_user or not cd_abastecimento_autorizado(p_user,l) or v.criado_em<now()-interval '30 minutes' then raise exception 'Leia o código do produto novamente';end if;
 if o.etapa='abastecido' or exists(select 1 from cd_abastecimento_vm where operacao_id=o.id and estado in ('preparado','enviando','incerto','confirmado')) then raise exception 'Conferência encerrada ou em finalização';end if;
 select value into b from jsonb_array_elements(cd_abastecimento_manifesto(o.id)) where value->>'code'=v.codigo;
 if b is distinct from v.manifesto then raise exception 'A caixa foi alterada. Leia novamente';end if;
 if p_quantidade is null or p_quantidade<0 or p_quantidade>1000000 then raise exception 'Quantidade inválida';end if;
 if v.quantidade_tentada is not null and v.quantidade_tentada<>p_quantidade then raise exception 'Para recontar, leia o produto novamente';end if;
 expected:=case when v.linha_id like 'extra:%' then 0 else (b->'items'->>v.linha_id)::integer end;
 if expected is null then raise exception 'Produto fora desta caixa';end if;
 diff:=expected<>p_quantidade;
 if v.quantidade_tentada is null then
  update cd_abastecimento_validacoes set quantidade_tentada=p_quantidade where id=p_ticket;
  insert into cd_abastecimento_eventos(operacao_id,usuario_id,acao,dados) values(o.id,p_user,'contar-produto',jsonb_build_object('codigo',v.codigo,'linha',v.linha_id,'conferido',p_quantidade,'divergente',diff,'ticket',p_ticket));
 end if;
 if exists(select 1 from cd_abastecimento_itens where operacao_id=o.id and codigo=v.codigo and linha_id=v.linha_id and ultima_validacao=p_ticket) then return jsonb_build_object('saved',true,'mismatch',diff);end if;
 if coalesce((select revisao from cd_abastecimento_itens where operacao_id=o.id and codigo=v.codigo and linha_id=v.linha_id),0)<>v.contagem_revisao then raise exception 'A contagem deste produto foi atualizada. Leia o produto novamente antes de salvar';end if;
 if diff and not p_aceitar then return jsonb_build_object('saved',false,'mismatch',true);end if;
 insert into cd_abastecimento_itens(operacao_id,codigo,linha_id,quantidade,usuario_id,confirmado_em,revisao,ultima_validacao) values(o.id,v.codigo,v.linha_id,p_quantidade,p_user,now(),1,p_ticket) on conflict(operacao_id,codigo,linha_id) do update set quantidade=excluded.quantidade,usuario_id=p_user,confirmado_em=now(),revisao=cd_abastecimento_itens.revisao+1,ultima_validacao=p_ticket;
 if v.linha_id like 'extra:%' then
  update cd_abastecimento_extras set quantidade=p_quantidade,aceito=true where operacao_id=o.id and codigo=v.codigo and produto_id=substring(v.linha_id from 7)::bigint;
  if diff then insert into cd_ocorrencias(id,operacao_id,tipo,caixa,motivo,registrado_por,dados)values(p_ticket,o.id,'divergencia',v.codigo,'Produto extra encontrado na conferência',p_user,jsonb_build_object('origem','App Abastecimento','produto_id',substring(v.linha_id from 7),'quantity',p_quantidade,'product',(select nome from cd_abastecimento_extras where operacao_id=o.id and codigo=v.codigo and produto_id=substring(v.linha_id from 7)::bigint))) on conflict do nothing;end if;
 end if;
 return jsonb_build_object('saved',true,'mismatch',diff);
end $$;

create or replace function cd_abastecimento_fechar_caixa(p_user uuid,p_op uuid,p_codigo text,p_revisao integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o cd_operacoes;b jsonb;k text;counts jsonb:='{}';r cd_abastecimento_itens;result jsonb;oldcheck cd_abastecimento_caixas;
begin
 select * into o from cd_operacoes where id=p_op for update;
 select value into b from jsonb_array_elements(cd_abastecimento_manifesto(p_op)) where value->>'code'=p_codigo;
 if b is null then raise exception 'Caixa indisponível';end if;
 for k in select jsonb_object_keys(b->'items') loop
  select * into r from cd_abastecimento_itens where operacao_id=p_op and codigo=p_codigo and linha_id=k;
  if not found then raise exception 'Leia e confira todos os produtos desta caixa';end if;
  counts:=jsonb_set(counts,array[k],to_jsonb(r.quantidade));
 end loop;
 if exists(select 1 from cd_abastecimento_extras where operacao_id=p_op and codigo=p_codigo and not aceito) then raise exception 'Confira os produtos extras antes de fechar a caixa';end if;
 select * into oldcheck from cd_abastecimento_caixas where operacao_id=p_op and codigo=p_codigo;
 if found and oldcheck.usuario_id=p_user and oldcheck.manifesto=b and oldcheck.contagens=counts and not exists(select 1 from cd_abastecimento_itens where operacao_id=p_op and codigo=p_codigo and confirmado_em>oldcheck.confirmado_em) then return jsonb_build_object('saved',true,'revision',oldcheck.revisao);end if;
 result:=cd_abastecimento_conferir(p_user,p_op,p_codigo,counts,true,p_revisao);
 return jsonb_build_object('revision',(select revisao from cd_abastecimento_caixas where operacao_id=p_op and codigo=p_codigo),'saved',result->'saved','mismatch',coalesce(result->'differences','{}')<>'{}'::jsonb);
end $$;
