CREATE TABLE public.indicadores_acuracidade (
  ano integer NOT NULL,
  mes integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  sku integer,
  total_vm integer,
  total_cd integer,
  tipos integer,
  acurados integer,
  divergencias integer,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ano, mes)
);
GRANT ALL ON public.indicadores_acuracidade TO service_role;
ALTER TABLE public.indicadores_acuracidade ENABLE ROW LEVEL SECURITY;
INSERT INTO public.indicadores_acuracidade (ano, mes, sku, total_vm, total_cd, tipos, acurados, divergencias) VALUES
(2026,1,701,8540,9006,589,428,161),
(2026,2,716,43317,43494,1242,942,300),
(2026,3,737,22798,22932,1230,938,292),
(2026,4,747,16924,17283,626,495,131),
(2026,5,762,19190,19062,1276,953,323),
(2026,6,777,20879,21775,663,448,215),
(2026,8,800,40665,40541,1398,905,493);