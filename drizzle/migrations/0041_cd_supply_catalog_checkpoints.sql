-- Only complete snapshots may authorize a barcode. Partial downloads are
-- private checkpoints and can be resumed after a timeout.
alter table cd_abastecimento_catalogos add column completo boolean not null default true;
alter table cd_abastecimento_catalogos add column sync jsonb;
alter table cd_abastecimento_catalogos add column origem_em timestamptz;
create index on cd_abastecimento_catalogos(local_id,criado_em desc) where completo;
