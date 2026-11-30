CREATE TABLE public.demandas_contagem (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  tipo text NOT NULL DEFAULT 'contagem',
  origem_id uuid REFERENCES public.demandas_contagem(id) ON DELETE CASCADE,
  local_id integer NOT NULL,
  local_nome text NOT NULL,
  titulo text NOT NULL,
  status text NOT NULL DEFAULT 'aberta',
  operador text,
  itens jsonb NOT NULL DEFAULT '[]'::jsonb,
  contagens jsonb NOT NULL DEFAULT '{}'::jsonb,
  aplicados jsonb NOT NULL DEFAULT '[]'::jsonb,
  criado_em timestamptz NOT NULL DEFAULT now(),
  iniciado_em timestamptz,
  finalizado_em timestamptz,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.demandas_contagem TO service_role;
ALTER TABLE public.demandas_contagem ENABLE ROW LEVEL SECURITY;
CREATE INDEX demandas_contagem_origem_idx ON public.demandas_contagem(origem_id);