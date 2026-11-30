-- Durable deletion markers allow PWAs to discard only explicitly removed test data.
create table if not exists public.cd_simulacoes_removidas (
  operacao_id uuid primary key,
  vm_id bigint not null unique,
  removido_em timestamptz not null default now()
);
alter table public.cd_simulacoes_removidas enable row level security;
revoke all on public.cd_simulacoes_removidas from public, anon, authenticated;
grant select, insert on public.cd_simulacoes_removidas to service_role;
