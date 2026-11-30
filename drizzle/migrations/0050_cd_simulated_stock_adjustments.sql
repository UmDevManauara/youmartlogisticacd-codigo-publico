-- Ledger de correções exclusivamente simulado. Não altera estoques do VM nem da loja.
create table if not exists public.cd_simulacao_ajustes_cd (
  operacao_id uuid not null references public.cd_operacoes(id) on delete cascade,
  caixa text not null, linha text not null, produto_id bigint not null,
  cd_id bigint not null, quantidade bigint not null, antes bigint not null,
  depois bigint not null check (depois >= 0), motivo text not null,
  ator uuid not null, criado_em timestamptz not null default now(),
  primary key(operacao_id,caixa,linha)
);
alter table public.cd_simulacao_ajustes_cd enable row level security;
alter table public.cd_simulacao_ajustes_cd add column if not exists sequencia bigint generated always as identity;
alter table public.cd_simulacao_ajustes_cd add column if not exists ator_nome text not null default '';
revoke all on public.cd_simulacao_ajustes_cd from anon,authenticated;
grant all on public.cd_simulacao_ajustes_cd to service_role;

-- A visão recalcula a divergência a partir da conferência, sem quantidades do navegador.
create or replace view public.cd_divergencias_estoque with (security_invoker=true) as
with expected as (
 select o.id operacao_id,o.local_id,o.local_nome,o.vm_id,o.rota,o.simulacao,o.atualizado_em,
   b->>'code' caixa,i.key linha,coalesce(p->>'name',i.key) produto,
   (p->>'vmProductId')::bigint produto_id,i.value::bigint enviado,
   coalesce(c.quantidade,0)::bigint conferido
 from public.cd_operacoes o
 cross join lateral jsonb_array_elements(coalesce(o.dados->'boxes','[]')) b
 cross join lateral jsonb_each_text(coalesce(b->'items','{}')) i
 left join lateral (select x p from jsonb_array_elements(coalesce(o.dados->'products','[]')) x where x->>'id'=i.key limit 1) prod on true
 left join public.cd_abastecimento_itens c on c.operacao_id=o.id and c.codigo=b->>'code' and c.linha_id=i.key
 where o.etapa='abastecido' and coalesce(b->>'status','closed')='closed'
 and (exists(select 1 from public.cd_abastecimento_caixas cb where cb.operacao_id=o.id and cb.codigo=b->>'code')
   or exists(select 1 from public.cd_abastecimento_itens ci where ci.operacao_id=o.id and ci.codigo=b->>'code'))
), extras as (
 select o.id,o.local_id,o.local_nome,o.vm_id,o.rota,o.simulacao,o.atualizado_em,
  e.codigo,'extra:'||e.produto_id,e.nome,e.produto_id,0::bigint,e.quantidade::bigint
 from public.cd_abastecimento_extras e join public.cd_operacoes o on o.id=e.operacao_id
 where o.etapa='abastecido' and e.aceito and e.quantidade>0
), all_rows as (select * from expected union all select * from extras)
select r.*, r.conferido-r.enviado diferenca,
 case when r.enviado=0 then 'extra' when r.conferido<r.enviado then 'faltou' else 'mais' end tipo,
 a.antes,a.depois,a.motivo,a.ator,a.criado_em ajustado_em,a.ator_nome
from all_rows r left join public.cd_simulacao_ajustes_cd a
on a.operacao_id=r.operacao_id and a.caixa=r.caixa and a.linha=r.linha
where r.conferido<>r.enviado;
revoke all on public.cd_divergencias_estoque from anon,authenticated;
grant select on public.cd_divergencias_estoque to service_role;

drop function if exists public.cd_simulacao_ajustar_cd(uuid,text,text,uuid,text,bigint,bigint,boolean);
create or replace function public.cd_simulacao_ajustar_cd(
 p_operacao uuid,p_caixa text,p_linha text,p_ator uuid,p_motivo text,
 p_cd bigint,p_referencia bigint,p_devolucao_confirmada boolean default false,p_nome text default ''
) returns jsonb language plpgsql security definer set search_path=public as $$
declare o public.cd_operacoes; d record; a public.cd_simulacao_ajustes_cd;
 saldo bigint; novo bigint;
begin
 select * into o from cd_operacoes where id=p_operacao for update;
 if not found or not o.simulacao then raise exception 'Ajuste permitido somente em simulação.'; end if;
 if o.etapa<>'abastecido' then raise exception 'Finalize o abastecimento antes de ajustar.'; end if;
 select * into a from cd_simulacao_ajustes_cd where operacao_id=p_operacao and caixa=p_caixa and linha=p_linha;
 if found then return to_jsonb(a); end if;
 select * into d from cd_divergencias_estoque where operacao_id=p_operacao and caixa=p_caixa and linha=p_linha;
 if not found or d.produto_id is null then raise exception 'Divergência indisponível. Atualize a lista.'; end if;
 if length(trim(coalesce(p_motivo,'')))<3 then raise exception 'Informe o motivo do ajuste.'; end if;
 if d.diferenca<0 and not p_devolucao_confirmada then raise exception 'Confirme o retorno físico ao CD.'; end if;
 if p_cd is null or p_cd<=0 or p_referencia is null or p_referencia<0 then raise exception 'Saldo de referência do CD indisponível.'; end if;
 -- Serializa ajustes do mesmo produto/CD, inclusive em pedidos de lojas distintas.
 perform pg_advisory_xact_lock(hashtextextended('cd-sim:'||p_cd||':'||d.produto_id,0));
 select depois into saldo from cd_simulacao_ajustes_cd where cd_id=p_cd and produto_id=d.produto_id order by sequencia desc limit 1;
 saldo:=coalesce(saldo,p_referencia);
 novo:=saldo-d.diferenca;
 if novo<0 then raise exception 'Saldo simulado insuficiente no CD: % un. disponíveis.',saldo; end if;
 insert into cd_simulacao_ajustes_cd(operacao_id,caixa,linha,produto_id,cd_id,quantidade,antes,depois,motivo,ator,ator_nome)
 values(p_operacao,p_caixa,p_linha,d.produto_id,p_cd,-d.diferenca,saldo,novo,trim(p_motivo),p_ator,left(p_nome,200)) returning * into a;
 insert into cd_eventos(operacao_id,ator,acao,detalhes) values(p_operacao,p_ator,'abastecimento-ajuste-cd-simulado',
 jsonb_build_object('caixa',p_caixa,'linha',p_linha,'produto',d.produto,'quantidade',abs(d.diferenca),'antes',saldo,'depois',novo,'motivo',trim(p_motivo),'simulacao',true));
 return to_jsonb(a);
end $$;
revoke all on function public.cd_simulacao_ajustar_cd(uuid,text,text,uuid,text,bigint,bigint,boolean,text) from public,anon,authenticated;
grant execute on function public.cd_simulacao_ajustar_cd(uuid,text,text,uuid,text,bigint,bigint,boolean,text) to service_role;
