-- Manager-only read references. Never contains or executes a VM stock write.
create table cd_history_stock_references(operacao_id uuid not null references cd_operacoes(id),produto_id bigint not null,cd_disponivel numeric,par numeric,consultado_em timestamptz not null default now(),primary key(operacao_id,produto_id));
alter table cd_history_stock_references enable row level security;
revoke all on cd_history_stock_references from public,anon,authenticated;
grant all on cd_history_stock_references to service_role;
