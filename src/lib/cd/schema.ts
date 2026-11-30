import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../integrations/supabase/types";
import type { Json } from "../../integrations/supabase/types";
import type { Operation } from "./api.server";
import type { Pick } from "../../../pwa-repositor/src/domain";

// Domain types override the generator's generic JSON/non-null RPC definitions.
type Table<Row> = { Row: Row; Insert: Partial<Row>; Update: Partial<Row>; Relationships: [] };
type Device = {
  id: string;
  nome: string;
  ativo: boolean;
  secret_id: string;
  ativado_por: string;
  criado_em: string;
};
type Preference = {
  produto_id: number;
  via: "box" | "pack";
  unidades: number;
  atualizado_por: string;
  atualizado_em: string;
};
type Receipt = {
  id: string;
  operacao_id: string;
  ator: string;
  hash: string;
  revisao: number;
  criado_em: string;
};
type Printer = {
  id: string;
  nome: string;
  token_hash: string;
  codigo_pareamento: string | null;
  ativa: boolean;
  ultimo_contato: string | null;
  criado_em: string;
};
type PrintJob = {
  id: string;
  operacao_id: string;
  caixa_id: string;
  codigo: string;
  local_nome: string;
  unidades: number;
  zpl: string;
  solicitado_por: string;
  impressora_id: string | null;
  estado: string;
  tentativas: number;
  criado_em: string;
  iniciado_em: string | null;
  concluido_em: string | null;
  erro: string | null;
};
type CDSchema = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Omit<
      Database["public"]["Tables"],
      | "cd_operacoes"
      | "cd_dispositivos"
      | "cd_produto_envio"
      | "cd_comandos"
      | "cd_eventos"
      | "cd_impressoras"
      | "cd_impressoes"
      | "cd_picklist_cancelamentos"
    > & {
      cd_simulacoes_removidas: Table<{
        operacao_id: string;
        vm_id: number;
        removido_em: string;
      }>;
      cd_picklist_cancelamentos: Table<{
        vm_id: number;
        operacao_id: string;
        estado: string;
        gestor_id: string;
        gestor_nome: string;
        motivo: string;
        referencia: Json;
        tentativas: number;
        erro: string | null;
        criado_em: string;
        atualizado_em: string;
        confirmado_em: string | null;
      }>;
      cd_diagnosticos: Table<{
        id: string;
        request_id: string | null;
        ator: string | null;
        operacao_id: string | null;
        origem: string;
        evento: string;
        nivel: string;
        detalhes: Json;
        criado_em: string;
      }>;
      cd_operacoes: Table<Operation>;
      cd_dispositivos: Table<Device>;
      cd_produto_envio: Table<Preference>;
      cd_comandos: Table<Receipt>;
      cd_eventos: Table<{
        id: number;
        operacao_id: string;
        ator: string | null;
        acao: string;
        detalhes: Json;
        criado_em: string;
      }>;
      cd_impressoras: Table<Printer>;
      cd_impressoes: Table<PrintJob>;
    };
    Functions: Omit<
      Database["public"]["Functions"],
      | "cd_token_aparelho"
      | "cd_ativar_aparelho"
      | "cd_sync_lock"
      | "cd_gravar"
      | "cd_avancar_transporte"
      | "cd_avancar_abastecimento"
      | "cd_claim_print"
      | "cd_finish_print"
    > & {
      cd_token_aparelho: { Args: { p_id: string }; Returns: string };
      cd_gestao_etapa: {
        Args: {
          p_op: string;
          p_cmd: string;
          p_hash: string;
          p_revisao: number;
          p_ator: string;
          p_etapa: string;
          p_motivo: string;
          p_rota: string | null;
        };
        Returns: Json;
      };
      cd_gestao_abastecer_simulacao: {
        Args: {
          p_op: string;
          p_cmd: string;
          p_hash: string;
          p_revisao: number;
          p_ator: string;
          p_nome: string;
          p_motivo: string;
        };
        Returns: Json;
      };
      cd_ativar_aparelho: {
        Args: { p_id: string; p_nome: string; p_token: string; p_ator: string };
        Returns: null;
      };
      cd_sync_lock: { Args: { p_op: string; p_lock: string }; Returns: boolean };
      cd_gravar: {
        Args: {
          p_op: string;
          p_cmd: string;
          p_hash: string;
          p_revisao: number;
          p_ator: string;
          p_aparelho: string | null;
          p_gestor: boolean;
          p_acao: string;
          p_dados: Pick;
          p_liberada: boolean | null;
          p_responsavel: string | null;
          p_motivo: string | null;
        };
        Returns: Operation;
      };
      cd_avancar_transporte: {
        Args: {
          p_op: string;
          p_cmd: string;
          p_hash: string;
          p_revisao: number;
          p_ator: string;
          p_acao: string;
        };
        Returns: Operation;
      };
      cd_avancar_abastecimento: {
        Args: {
          p_op: string;
          p_cmd: string;
          p_hash: string;
          p_revisao: number;
          p_ator: string;
          p_acao: string;
          p_dados: Pick;
        };
        Returns: Operation;
      };
      cd_claim_print: {
        Args: { p_impressora: string; p_token_hash: string };
        Returns: PrintJob | null;
      };
      cd_finish_print: {
        Args: {
          p_impressora: string;
          p_token_hash: string;
          p_job: string;
          p_ok: boolean;
          p_erro: string | null;
        };
        Returns: null;
      };
    };
  };
};
export type CDClient = SupabaseClient<CDSchema>;
