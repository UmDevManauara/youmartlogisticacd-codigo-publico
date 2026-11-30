-- Product freshness is independent from a failed store planogram or photo.
-- Reuse a successfully completed bootstrap rather than downloading it again.
update cd_catalog_state set produtos_ate=(select max(r.inicio) from cd_catalog_runs r where exists(select 1 from cd_catalog_tasks t where t.run_id=r.id and t.tipo='products') and not exists(select 1 from cd_catalog_tasks t where t.run_id=r.id and t.tipo='products' and t.status<>'done')) where id and produtos_ate is null;
