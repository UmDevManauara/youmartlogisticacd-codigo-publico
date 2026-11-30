ALTER TABLE public.demandas_contagem
  ADD COLUMN IF NOT EXISTS parte_de uuid REFERENCES public.demandas_contagem(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS apelido text;

CREATE INDEX IF NOT EXISTS demandas_contagem_parte_de_idx ON public.demandas_contagem(parte_de);