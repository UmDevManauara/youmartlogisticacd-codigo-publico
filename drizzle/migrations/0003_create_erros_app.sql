CREATE TABLE public.erros_app (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ocorrido_em timestamptz NOT NULL DEFAULT now(),
  rota text,
  mensagem text NOT NULL,
  stack text,
  apelido text,
  codigo text,
  user_agent text,
  versao text
);

CREATE INDEX erros_app_ocorrido_em_idx ON public.erros_app (ocorrido_em DESC);

GRANT ALL ON public.erros_app TO service_role;

ALTER TABLE public.erros_app ENABLE ROW LEVEL SECURITY;
