-- Operational diagnostics: no credentials or request/response bodies.
CREATE TABLE IF NOT EXISTS public.cd_diagnosticos (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid, ator uuid,
 operacao_id uuid REFERENCES public.cd_operacoes(id) ON DELETE SET NULL,
 origem text NOT NULL CHECK (origem IN ('api','vm','pwa')),
 evento text NOT NULL CHECK (length(evento) BETWEEN 1 AND 80),
 nivel text NOT NULL DEFAULT 'info' CHECK (nivel IN ('info','warn','error')),
 detalhes jsonb NOT NULL DEFAULT '{}' CHECK (octet_length(detalhes::text) <= 12000),
 criado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cd_diagnosticos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cd_diagnosticos FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.cd_diagnosticos TO service_role;
CREATE INDEX IF NOT EXISTS cd_diagnosticos_operacao_data ON public.cd_diagnosticos(operacao_id,criado_em DESC);
CREATE INDEX IF NOT EXISTS cd_diagnosticos_data ON public.cd_diagnosticos(criado_em DESC);
CREATE INDEX IF NOT EXISTS cd_diagnosticos_request ON public.cd_diagnosticos(request_id) WHERE request_id IS NOT NULL;
