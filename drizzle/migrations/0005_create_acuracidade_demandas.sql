CREATE TABLE public.acuracidade_demandas (
  demanda_id uuid PRIMARY KEY REFERENCES public.demandas_contagem(id) ON DELETE CASCADE,
  ano integer NOT NULL,
  mes integer NOT NULL,
  sku integer,
  total_vm integer NOT NULL DEFAULT 0,
  total_cd integer NOT NULL DEFAULT 0,
  tipos integer NOT NULL DEFAULT 0,
  acurados integer NOT NULL DEFAULT 0,
  divergencias integer NOT NULL DEFAULT 0,
  registrado_em timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.acuracidade_demandas TO service_role;
ALTER TABLE public.acuracidade_demandas ENABLE ROW LEVEL SECURITY;
CREATE INDEX acuracidade_demandas_ano_mes ON public.acuracidade_demandas(ano, mes);