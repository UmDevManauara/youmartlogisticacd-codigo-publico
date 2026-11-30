export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      acuracidade_demandas: {
        Row: {
          acurados: number
          ano: number
          demanda_id: string
          divergencias: number
          mes: number
          registrado_em: string
          sku: number | null
          tipos: number
          total_cd: number
          total_vm: number
        }
        Insert: {
          acurados?: number
          ano: number
          demanda_id: string
          divergencias?: number
          mes: number
          registrado_em?: string
          sku?: number | null
          tipos?: number
          total_cd?: number
          total_vm?: number
        }
        Update: {
          acurados?: number
          ano?: number
          demanda_id?: string
          divergencias?: number
          mes?: number
          registrado_em?: string
          sku?: number | null
          tipos?: number
          total_cd?: number
          total_vm?: number
        }
        Relationships: [
          {
            foreignKeyName: "acuracidade_demandas_demanda_id_fkey"
            columns: ["demanda_id"]
            isOneToOne: true
            referencedRelation: "demandas_contagem"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_abastecimento_caixas: {
        Row: {
          codigo: string
          confirmado_em: string
          contagens: Json
          diferencas: Json
          manifesto: Json
          nao_conferidos: Json
          operacao_id: string
          revisao: number
          usuario_id: string
        }
        Insert: {
          codigo: string
          confirmado_em?: string
          contagens: Json
          diferencas: Json
          manifesto: Json
          nao_conferidos?: Json
          operacao_id: string
          revisao?: number
          usuario_id: string
        }
        Update: {
          codigo?: string
          confirmado_em?: string
          contagens?: Json
          diferencas?: Json
          manifesto?: Json
          nao_conferidos?: Json
          operacao_id?: string
          revisao?: number
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_abastecimento_caixas_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_abastecimento_catalogos: {
        Row: {
          completo: boolean
          criado_em: string
          expira_em: string
          id: string
          local_id: string
          origem_em: string | null
          produtos: Json
          sync: Json | null
        }
        Insert: {
          completo?: boolean
          criado_em?: string
          expira_em?: string
          id?: string
          local_id: string
          origem_em?: string | null
          produtos: Json
          sync?: Json | null
        }
        Update: {
          completo?: boolean
          criado_em?: string
          expira_em?: string
          id?: string
          local_id?: string
          origem_em?: string | null
          produtos?: Json
          sync?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "cd_abastecimento_catalogos_local_id_fkey"
            columns: ["local_id"]
            isOneToOne: false
            referencedRelation: "cd_locais"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_abastecimento_eventos: {
        Row: {
          acao: string
          criado_em: string
          dados: Json
          id: string
          operacao_id: string
          usuario_id: string
        }
        Insert: {
          acao: string
          criado_em?: string
          dados: Json
          id?: string
          operacao_id: string
          usuario_id: string
        }
        Update: {
          acao?: string
          criado_em?: string
          dados?: Json
          id?: string
          operacao_id?: string
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_abastecimento_eventos_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_abastecimento_extras: {
        Row: {
          aceito: boolean
          aplicado_em: string | null
          barcode: string
          codigo: string
          criado_em: string
          nao_conferido: boolean
          nome: string
          operacao_id: string
          produto_id: number
          quantidade: number | null
          usuario_id: string
        }
        Insert: {
          aceito?: boolean
          aplicado_em?: string | null
          barcode: string
          codigo: string
          criado_em?: string
          nao_conferido?: boolean
          nome: string
          operacao_id: string
          produto_id: number
          quantidade?: number | null
          usuario_id: string
        }
        Update: {
          aceito?: boolean
          aplicado_em?: string | null
          barcode?: string
          codigo?: string
          criado_em?: string
          nao_conferido?: boolean
          nome?: string
          operacao_id?: string
          produto_id?: number
          quantidade?: number | null
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_abastecimento_extras_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_abastecimento_itens: {
        Row: {
          codigo: string
          confirmado_em: string
          linha_id: string
          operacao_id: string
          quantidade: number
          revisao: number
          ultima_validacao: string | null
          usuario_id: string
        }
        Insert: {
          codigo: string
          confirmado_em?: string
          linha_id: string
          operacao_id: string
          quantidade: number
          revisao?: number
          ultima_validacao?: string | null
          usuario_id: string
        }
        Update: {
          codigo?: string
          confirmado_em?: string
          linha_id?: string
          operacao_id?: string
          quantidade?: number
          revisao?: number
          ultima_validacao?: string | null
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_abastecimento_itens_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_abastecimento_recebimentos: {
        Row: {
          codigo: string
          criado_em: string
          local_id: string
          manifesto: Json
          operacao_id: string
          position: Json | null
          usuario_id: string
        }
        Insert: {
          codigo: string
          criado_em?: string
          local_id: string
          manifesto: Json
          operacao_id: string
          position?: Json | null
          usuario_id: string
        }
        Update: {
          codigo?: string
          criado_em?: string
          local_id?: string
          manifesto?: Json
          operacao_id?: string
          position?: Json | null
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_abastecimento_recebimentos_local_id_fkey"
            columns: ["local_id"]
            isOneToOne: false
            referencedRelation: "cd_locais"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_abastecimento_recebimentos_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_abastecimento_validacoes: {
        Row: {
          barcode: string
          codigo: string
          contagem_revisao: number
          criado_em: string
          id: string
          linha_id: string
          manifesto: Json
          operacao_id: string
          quantidade_tentada: number | null
          usuario_id: string
        }
        Insert: {
          barcode: string
          codigo: string
          contagem_revisao?: number
          criado_em?: string
          id: string
          linha_id: string
          manifesto: Json
          operacao_id: string
          quantidade_tentada?: number | null
          usuario_id: string
        }
        Update: {
          barcode?: string
          codigo?: string
          contagem_revisao?: number
          criado_em?: string
          id?: string
          linha_id?: string
          manifesto?: Json
          operacao_id?: string
          quantidade_tentada?: number | null
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_abastecimento_validacoes_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_abastecimento_vm: {
        Row: {
          ajuste_confirmado_em: string | null
          atualizado_em: string
          contagens: Json
          erro: string | null
          escopo: string | null
          estado: string
          fase: string
          iniciado_em: string
          manifesto: Json
          operacao_id: string
          origem: string
          referencia_vm: Json | null
          usuario_id: string
          vm_antes: Json | null
        }
        Insert: {
          ajuste_confirmado_em?: string | null
          atualizado_em?: string
          contagens: Json
          erro?: string | null
          escopo?: string | null
          estado: string
          fase?: string
          iniciado_em?: string
          manifesto: Json
          operacao_id: string
          origem?: string
          referencia_vm?: Json | null
          usuario_id: string
          vm_antes?: Json | null
        }
        Update: {
          ajuste_confirmado_em?: string | null
          atualizado_em?: string
          contagens?: Json
          erro?: string | null
          escopo?: string | null
          estado?: string
          fase?: string
          iniciado_em?: string
          manifesto?: Json
          operacao_id?: string
          origem?: string
          referencia_vm?: Json | null
          usuario_id?: string
          vm_antes?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "cd_abastecimento_vm_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: true
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_caixas_pendencias: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          codigo: string
          criado_em: string
          estado: string
          id: string
          local_destino: string | null
          local_encontrado: string | null
          motivo: string | null
          ocorrencia_id: string
          operacao_id: string | null
          rota_id: string | null
        }
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          codigo: string
          criado_em?: string
          estado?: string
          id?: string
          local_destino?: string | null
          local_encontrado?: string | null
          motivo?: string | null
          ocorrencia_id: string
          operacao_id?: string | null
          rota_id?: string | null
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          codigo?: string
          criado_em?: string
          estado?: string
          id?: string
          local_destino?: string | null
          local_encontrado?: string | null
          motivo?: string | null
          ocorrencia_id?: string
          operacao_id?: string | null
          rota_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cd_caixas_pendencias_local_destino_fkey"
            columns: ["local_destino"]
            isOneToOne: false
            referencedRelation: "cd_locais"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_caixas_pendencias_local_encontrado_fkey"
            columns: ["local_encontrado"]
            isOneToOne: false
            referencedRelation: "cd_locais"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_caixas_pendencias_ocorrencia_id_fkey"
            columns: ["ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "cd_ocorrencias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_caixas_pendencias_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_caixas_pendencias_rota_id_fkey"
            columns: ["rota_id"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_catalog_installations: {
        Row: {
          ativo: boolean
          id: number
          local_id: string
          machine_id: number
          produtos: number[]
          sincronizado_em: string | null
          visto_run: string | null
        }
        Insert: {
          ativo?: boolean
          id: number
          local_id: string
          machine_id: number
          produtos?: number[]
          sincronizado_em?: string | null
          visto_run?: string | null
        }
        Update: {
          ativo?: boolean
          id?: number
          local_id?: string
          machine_id?: number
          produtos?: number[]
          sincronizado_em?: string | null
          visto_run?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cd_catalog_installations_local_id_fkey"
            columns: ["local_id"]
            isOneToOne: false
            referencedRelation: "cd_locais"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_catalog_products: {
        Row: {
          ativo: boolean
          atualizado_em: string
          barcodes: Json
          foto_baixada: string | null
          foto_origem: string | null
          foto_url: string | null
          id: number
          nome: string
        }
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          barcodes?: Json
          foto_baixada?: string | null
          foto_origem?: string | null
          foto_url?: string | null
          id: number
          nome: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          barcodes?: Json
          foto_baixada?: string | null
          foto_origem?: string | null
          foto_url?: string | null
          id?: number
          nome?: string
        }
        Relationships: []
      }
      cd_catalog_runs: {
        Row: {
          erro: string | null
          fim: string | null
          id: string
          inicio: string
          status: string
        }
        Insert: {
          erro?: string | null
          fim?: string | null
          id?: string
          inicio?: string
          status?: string
        }
        Update: {
          erro?: string | null
          fim?: string | null
          id?: string
          inicio?: string
          status?: string
        }
        Relationships: []
      }
      cd_catalog_state: {
        Row: {
          id: boolean
          produtos_ate: string | null
          ultima_tentativa: string | null
          ultimo_sucesso: string | null
        }
        Insert: {
          id?: boolean
          produtos_ate?: string | null
          ultima_tentativa?: string | null
          ultimo_sucesso?: string | null
        }
        Update: {
          id?: boolean
          produtos_ate?: string | null
          ultima_tentativa?: string | null
          ultimo_sucesso?: string | null
        }
        Relationships: []
      }
      cd_catalog_tasks: {
        Row: {
          chave: string
          dados: Json
          disponivel_em: string
          erro: string | null
          id: number
          lease: string | null
          lease_ate: string | null
          run_id: string
          status: string
          tentativas: number
          tipo: string
        }
        Insert: {
          chave: string
          dados: Json
          disponivel_em?: string
          erro?: string | null
          id?: never
          lease?: string | null
          lease_ate?: string | null
          run_id: string
          status?: string
          tentativas?: number
          tipo: string
        }
        Update: {
          chave?: string
          dados?: Json
          disponivel_em?: string
          erro?: string | null
          id?: never
          lease?: string | null
          lease_ate?: string | null
          run_id?: string
          status?: string
          tentativas?: number
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_catalog_tasks_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "cd_catalog_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_comandos: {
        Row: {
          ator: string
          criado_em: string
          hash: string
          id: string
          operacao_id: string
          revisao: number
        }
        Insert: {
          ator: string
          criado_em?: string
          hash: string
          id: string
          operacao_id: string
          revisao: number
        }
        Update: {
          ator?: string
          criado_em?: string
          hash?: string
          id?: string
          operacao_id?: string
          revisao?: number
        }
        Relationships: [
          {
            foreignKeyName: "cd_comandos_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_diagnosticos: {
        Row: {
          ator: string | null
          criado_em: string
          detalhes: Json
          evento: string
          id: string
          nivel: string
          operacao_id: string | null
          origem: string
          request_id: string | null
        }
        Insert: {
          ator?: string | null
          criado_em?: string
          detalhes?: Json
          evento: string
          id?: string
          nivel?: string
          operacao_id?: string | null
          origem: string
          request_id?: string | null
        }
        Update: {
          ator?: string | null
          criado_em?: string
          detalhes?: Json
          evento?: string
          id?: string
          nivel?: string
          operacao_id?: string | null
          origem?: string
          request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cd_diagnosticos_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_dispositivos: {
        Row: {
          ativado_por: string
          ativo: boolean
          criado_em: string
          id: string
          nome: string
          secret_id: string
        }
        Insert: {
          ativado_por: string
          ativo?: boolean
          criado_em?: string
          id: string
          nome: string
          secret_id: string
        }
        Update: {
          ativado_por?: string
          ativo?: boolean
          criado_em?: string
          id?: string
          nome?: string
          secret_id?: string
        }
        Relationships: []
      }
      cd_erros_operacionais: {
        Row: {
          atualizado_em: string
          causa: string
          codigo: string
          conferido_atual: number
          conferido_inicial: number
          criado_em: string
          detectado_por: string | null
          enviado: number
          estado: string
          gestor_email: string | null
          gestor_id: string | null
          id: string
          linha_id: string
          local_id: string
          local_nome: string
          motivo: string | null
          operacao_id: string
          origem: string
          produto_id: number | null
          produto_nome: string
          responsavel_id: string | null
          separador_id: string | null
          ultima_contagem_por: string | null
          vm_id: number
        }
        Insert: {
          atualizado_em?: string
          causa?: string
          codigo: string
          conferido_atual: number
          conferido_inicial: number
          criado_em?: string
          detectado_por?: string | null
          enviado: number
          estado?: string
          gestor_email?: string | null
          gestor_id?: string | null
          id?: string
          linha_id: string
          local_id: string
          local_nome: string
          motivo?: string | null
          operacao_id: string
          origem?: string
          produto_id?: number | null
          produto_nome: string
          responsavel_id?: string | null
          separador_id?: string | null
          ultima_contagem_por?: string | null
          vm_id: number
        }
        Update: {
          atualizado_em?: string
          causa?: string
          codigo?: string
          conferido_atual?: number
          conferido_inicial?: number
          criado_em?: string
          detectado_por?: string | null
          enviado?: number
          estado?: string
          gestor_email?: string | null
          gestor_id?: string | null
          id?: string
          linha_id?: string
          local_id?: string
          local_nome?: string
          motivo?: string | null
          operacao_id?: string
          origem?: string
          produto_id?: number | null
          produto_nome?: string
          responsavel_id?: string | null
          separador_id?: string | null
          ultima_contagem_por?: string | null
          vm_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "cd_erros_operacionais_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_erros_operacionais_eventos: {
        Row: {
          acao: string
          ator: string | null
          criado_em: string
          dados: Json
          erro_id: string
          id: string
          nome_ator: string
        }
        Insert: {
          acao: string
          ator?: string | null
          criado_em?: string
          dados: Json
          erro_id: string
          id?: string
          nome_ator: string
        }
        Update: {
          acao?: string
          ator?: string | null
          criado_em?: string
          dados?: Json
          erro_id?: string
          id?: string
          nome_ator?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_erros_operacionais_eventos_erro_id_fkey"
            columns: ["erro_id"]
            isOneToOne: false
            referencedRelation: "cd_erros_operacionais"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_eventos: {
        Row: {
          acao: string
          ator: string | null
          criado_em: string
          detalhes: Json
          id: number
          operacao_id: string
        }
        Insert: {
          acao: string
          ator?: string | null
          criado_em?: string
          detalhes?: Json
          id?: never
          operacao_id: string
        }
        Update: {
          acao?: string
          ator?: string | null
          criado_em?: string
          detalhes?: Json
          id?: never
          operacao_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_eventos_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_impressoes: {
        Row: {
          caixa_id: string
          codigo: string
          concluido_em: string | null
          criado_em: string
          erro: string | null
          estado: string
          id: string
          impressora_id: string | null
          iniciado_em: string | null
          local_nome: string
          operacao_id: string
          solicitado_por: string
          tentativas: number
          unidades: number
          zpl: string
        }
        Insert: {
          caixa_id: string
          codigo: string
          concluido_em?: string | null
          criado_em?: string
          erro?: string | null
          estado?: string
          id?: string
          impressora_id?: string | null
          iniciado_em?: string | null
          local_nome: string
          operacao_id: string
          solicitado_por: string
          tentativas?: number
          unidades: number
          zpl: string
        }
        Update: {
          caixa_id?: string
          codigo?: string
          concluido_em?: string | null
          criado_em?: string
          erro?: string | null
          estado?: string
          id?: string
          impressora_id?: string | null
          iniciado_em?: string | null
          local_nome?: string
          operacao_id?: string
          solicitado_por?: string
          tentativas?: number
          unidades?: number
          zpl?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_impressoes_impressora_id_fkey"
            columns: ["impressora_id"]
            isOneToOne: false
            referencedRelation: "cd_impressoras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_impressoes_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_impressoras: {
        Row: {
          ativa: boolean
          codigo_pareamento: string | null
          criado_em: string
          id: string
          nome: string
          token_hash: string
          ultimo_contato: string | null
        }
        Insert: {
          ativa?: boolean
          codigo_pareamento?: string | null
          criado_em?: string
          id: string
          nome: string
          token_hash: string
          ultimo_contato?: string | null
        }
        Update: {
          ativa?: boolean
          codigo_pareamento?: string | null
          criado_em?: string
          id?: string
          nome?: string
          token_hash?: string
          ultimo_contato?: string | null
        }
        Relationships: []
      }
      cd_locais: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          endereco_completo: string
          id: string
          latitude: number | null
          longitude: number | null
          nome: string
          vm_location_id: number
        }
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          endereco_completo?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          nome: string
          vm_location_id: number
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          endereco_completo?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          nome?: string
          vm_location_id?: number
        }
        Relationships: []
      }
      cd_locais_eventos: {
        Row: {
          antes: Json
          ator: string
          criado_em: string
          depois: Json
          id: string
          local_id: string
        }
        Insert: {
          antes: Json
          ator: string
          criado_em?: string
          depois: Json
          id?: string
          local_id: string
        }
        Update: {
          antes?: Json
          ator?: string
          criado_em?: string
          depois?: Json
          id?: string
          local_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_locais_eventos_local_id_fkey"
            columns: ["local_id"]
            isOneToOne: false
            referencedRelation: "cd_locais"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_motorista_cargas: {
        Row: {
          atualizado_em: string
          chegou_em: string | null
          coletadas: string[]
          data_rota: string
          entregue_em: string | null
          entregues: string[]
          geral_pendente: boolean
          gps: Json | null
          motorista_id: string
          operacao_id: string
          parada_id: string
          pendencia: string | null
          previstas: string[]
          rota_id: string
          saiu_em: string | null
          teste_sessao: string | null
          usuario_id: string
        }
        Insert: {
          atualizado_em?: string
          chegou_em?: string | null
          coletadas?: string[]
          data_rota: string
          entregue_em?: string | null
          entregues?: string[]
          geral_pendente?: boolean
          gps?: Json | null
          motorista_id: string
          operacao_id: string
          parada_id: string
          pendencia?: string | null
          previstas: string[]
          rota_id: string
          saiu_em?: string | null
          teste_sessao?: string | null
          usuario_id: string
        }
        Update: {
          atualizado_em?: string
          chegou_em?: string | null
          coletadas?: string[]
          data_rota?: string
          entregue_em?: string | null
          entregues?: string[]
          geral_pendente?: boolean
          gps?: Json | null
          motorista_id?: string
          operacao_id?: string
          parada_id?: string
          pendencia?: string | null
          previstas?: string[]
          rota_id?: string
          saiu_em?: string | null
          teste_sessao?: string | null
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_motorista_cargas_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: true
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_motorista_cargas_teste_sessao_fkey"
            columns: ["teste_sessao"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_motorista_eventos: {
        Row: {
          acao: string
          ator: string
          criado_em: string
          id: string
          ocorrido_em: string
          operacao_id: string
          payload: Json
        }
        Insert: {
          acao: string
          ator: string
          criado_em?: string
          id: string
          ocorrido_em: string
          operacao_id: string
          payload: Json
        }
        Update: {
          acao?: string
          ator?: string
          criado_em?: string
          id?: string
          ocorrido_em?: string
          operacao_id?: string
          payload?: Json
        }
        Relationships: [
          {
            foreignKeyName: "cd_motorista_eventos_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_motorista_cargas"
            referencedColumns: ["operacao_id"]
          },
        ]
      }
      cd_motorista_saidas: {
        Row: {
          decidido_em: string | null
          decidido_por: string | null
          decisao: string | null
          id: string
          manifesto: Json
          motivo: string
          ordem: number
          sessao_id: string
          solicitado_em: string
          solicitado_por: string
          status: string
        }
        Insert: {
          decidido_em?: string | null
          decidido_por?: string | null
          decisao?: string | null
          id?: string
          manifesto: Json
          motivo: string
          ordem?: never
          sessao_id: string
          solicitado_em?: string
          solicitado_por: string
          status?: string
        }
        Update: {
          decidido_em?: string | null
          decidido_por?: string | null
          decisao?: string | null
          id?: string
          manifesto?: Json
          motivo?: string
          ordem?: never
          sessao_id?: string
          solicitado_em?: string
          solicitado_por?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_motorista_saidas_sessao_id_fkey"
            columns: ["sessao_id"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_motorista_test_outbox: {
        Row: {
          criado_em: string
          destino: string
          evento_id: string
          payload: Json
          sessao_id: string
        }
        Insert: {
          criado_em?: string
          destino?: string
          evento_id: string
          payload: Json
          sessao_id: string
        }
        Update: {
          criado_em?: string
          destino?: string
          evento_id?: string
          payload?: Json
          sessao_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_motorista_test_outbox_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: true
            referencedRelation: "cd_motorista_eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_motorista_test_outbox_sessao_id_fkey"
            columns: ["sessao_id"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_motorista_testes: {
        Row: {
          ativo: boolean
          ator_id: string
          criado_em: string
          expira_em: string
          gestor_id: string
          id: string
          rota: Json
          token_hash: string
        }
        Insert: {
          ativo?: boolean
          ator_id?: string
          criado_em?: string
          expira_em?: string
          gestor_id: string
          id?: string
          rota: Json
          token_hash: string
        }
        Update: {
          ativo?: boolean
          ator_id?: string
          criado_em?: string
          expira_em?: string
          gestor_id?: string
          id?: string
          rota?: Json
          token_hash?: string
        }
        Relationships: []
      }
      cd_ocorrencias: {
        Row: {
          atualizado_em: string
          caixa: string
          criado_em: string
          dados: Json
          decisao: string | null
          destino_sessao: string | null
          id: string
          motivo: string
          operacao_id: string | null
          registrado_por: string
          responsavel: string | null
          sessao_id: string | null
          status: string
          tipo: string
        }
        Insert: {
          atualizado_em?: string
          caixa?: string
          criado_em?: string
          dados?: Json
          decisao?: string | null
          destino_sessao?: string | null
          id: string
          motivo: string
          operacao_id?: string | null
          registrado_por: string
          responsavel?: string | null
          sessao_id?: string | null
          status?: string
          tipo: string
        }
        Update: {
          atualizado_em?: string
          caixa?: string
          criado_em?: string
          dados?: Json
          decisao?: string | null
          destino_sessao?: string | null
          id?: string
          motivo?: string
          operacao_id?: string | null
          registrado_por?: string
          responsavel?: string | null
          sessao_id?: string | null
          status?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_ocorrencias_destino_sessao_fkey"
            columns: ["destino_sessao"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_ocorrencias_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_ocorrencias_sessao_id_fkey"
            columns: ["sessao_id"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_ocorrencias_eventos: {
        Row: {
          acao: string
          ator: string
          criado_em: string
          detalhes: Json
          id: string
          ocorrencia_id: string
        }
        Insert: {
          acao: string
          ator: string
          criado_em?: string
          detalhes: Json
          id: string
          ocorrencia_id: string
        }
        Update: {
          acao?: string
          ator?: string
          criado_em?: string
          detalhes?: Json
          id?: string
          ocorrencia_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_ocorrencias_eventos_ocorrencia_id_fkey"
            columns: ["ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "cd_ocorrencias"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_operacoes: {
        Row: {
          aparelho: string | null
          atualizado_em: string
          criado_em: string
          criado_por: string
          dados: Json
          data_rota: string
          etapa: string
          id: string
          liberada: boolean
          local_id: string
          local_nome: string
          original: Json
          posse_ate: string | null
          pronto_em: string | null
          responsavel: string | null
          revisao: number
          rota: string
          rota_local_sessao: string | null
          simulacao: boolean
          simulacao_request: string | null
          sync: Json
          sync_ate: string | null
          sync_lock: string | null
          teste: boolean
          teste_sessao: string | null
          vm_id: number
        }
        Insert: {
          aparelho?: string | null
          atualizado_em?: string
          criado_em?: string
          criado_por: string
          dados: Json
          data_rota: string
          etapa?: string
          id?: string
          liberada?: boolean
          local_id: string
          local_nome: string
          original: Json
          posse_ate?: string | null
          pronto_em?: string | null
          responsavel?: string | null
          revisao?: number
          rota?: string
          rota_local_sessao?: string | null
          simulacao?: boolean
          simulacao_request?: string | null
          sync?: Json
          sync_ate?: string | null
          sync_lock?: string | null
          teste?: boolean
          teste_sessao?: string | null
          vm_id: number
        }
        Update: {
          aparelho?: string | null
          atualizado_em?: string
          criado_em?: string
          criado_por?: string
          dados?: Json
          data_rota?: string
          etapa?: string
          id?: string
          liberada?: boolean
          local_id?: string
          local_nome?: string
          original?: Json
          posse_ate?: string | null
          pronto_em?: string | null
          responsavel?: string | null
          revisao?: number
          rota?: string
          rota_local_sessao?: string | null
          simulacao?: boolean
          simulacao_request?: string | null
          sync?: Json
          sync_ate?: string | null
          sync_lock?: string | null
          teste?: boolean
          teste_sessao?: string | null
          vm_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "cd_operacoes_rota_local_sessao_fkey"
            columns: ["rota_local_sessao"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_operacoes_teste_sessao_fkey"
            columns: ["teste_sessao"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_picklist_cancelamentos: {
        Row: {
          atualizado_em: string
          confirmado_em: string | null
          criado_em: string
          erro: string | null
          estado: string
          gestor_id: string
          gestor_nome: string
          motivo: string
          operacao_id: string
          referencia: Json
          tentativas: number
          vm_id: number
        }
        Insert: {
          atualizado_em?: string
          confirmado_em?: string | null
          criado_em?: string
          erro?: string | null
          estado: string
          gestor_id: string
          gestor_nome: string
          motivo: string
          operacao_id: string
          referencia: Json
          tentativas?: number
          vm_id: number
        }
        Update: {
          atualizado_em?: string
          confirmado_em?: string | null
          criado_em?: string
          erro?: string | null
          estado?: string
          gestor_id?: string
          gestor_nome?: string
          motivo?: string
          operacao_id?: string
          referencia?: Json
          tentativas?: number
          vm_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "cd_picklist_cancelamentos_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: true
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_picklist_criadores: {
        Row: {
          ator: string
          criado_em: string
          nome: string
          request_id: string
          vm_id: number
        }
        Insert: {
          ator: string
          criado_em?: string
          nome: string
          request_id: string
          vm_id: number
        }
        Update: {
          ator?: string
          criado_em?: string
          nome?: string
          request_id?: string
          vm_id?: number
        }
        Relationships: []
      }
      cd_produto_envio: {
        Row: {
          atualizado_em: string
          atualizado_por: string
          produto_id: number
          unidades: number
          via: string
        }
        Insert: {
          atualizado_em?: string
          atualizado_por: string
          produto_id: number
          unidades: number
          via: string
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string
          produto_id?: number
          unidades?: number
          via?: string
        }
        Relationships: []
      }
      cd_rota_pedidos_audit: {
        Row: {
          acao: string
          ator: string
          criado_em: string
          dados: Json
          id: string
          sessao_id: string
        }
        Insert: {
          acao: string
          ator: string
          criado_em?: string
          dados: Json
          id?: string
          sessao_id: string
        }
        Update: {
          acao?: string
          ator?: string
          criado_em?: string
          dados?: Json
          id?: string
          sessao_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_rota_pedidos_audit_sessao_id_fkey"
            columns: ["sessao_id"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_rotas_encerramentos: {
        Row: {
          ator: string
          criado_em: string
          motivo: string
          resumo: Json
          sessao_id: string
          status: string
        }
        Insert: {
          ator: string
          criado_em?: string
          motivo: string
          resumo: Json
          sessao_id: string
          status: string
        }
        Update: {
          ator?: string
          criado_em?: string
          motivo?: string
          resumo?: Json
          sessao_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_rotas_encerramentos_sessao_id_fkey"
            columns: ["sessao_id"]
            isOneToOne: true
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_rotas_encerramentos_eventos: {
        Row: {
          acao: string
          ator: string
          criado_em: string
          id: string
          motivo: string
          resumo: Json
          sessao_id: string
        }
        Insert: {
          acao: string
          ator: string
          criado_em?: string
          id?: string
          motivo: string
          resumo: Json
          sessao_id: string
        }
        Update: {
          acao?: string
          ator?: string
          criado_em?: string
          id?: string
          motivo?: string
          resumo?: Json
          sessao_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_rotas_encerramentos_eventos_sessao_id_fkey"
            columns: ["sessao_id"]
            isOneToOne: false
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_route_stops: {
        Row: {
          alerta_desabastecida: boolean
          created_at: string
          data_original: string | null
          dia_semana: number
          duracao_minutos: number | null
          geral_id: string | null
          hora_checkin: string | null
          hora_checkout: string | null
          id: string
          is_urgent: boolean
          observacoes: string | null
          ordem: number
          route_id: string
          status: string
          store_id: string
          tipo_servico: string
          updated_at: string
        }
        Insert: {
          alerta_desabastecida?: boolean
          created_at?: string
          data_original?: string | null
          dia_semana: number
          duracao_minutos?: number | null
          geral_id?: string | null
          hora_checkin?: string | null
          hora_checkout?: string | null
          id?: string
          is_urgent?: boolean
          observacoes?: string | null
          ordem: number
          route_id: string
          status?: string
          store_id: string
          tipo_servico?: string
          updated_at?: string
        }
        Update: {
          alerta_desabastecida?: boolean
          created_at?: string
          data_original?: string | null
          dia_semana?: number
          duracao_minutos?: number | null
          geral_id?: string | null
          hora_checkin?: string | null
          hora_checkout?: string | null
          id?: string
          is_urgent?: boolean
          observacoes?: string | null
          ordem?: number
          route_id?: string
          status?: string
          store_id?: string
          tipo_servico?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_route_stops_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "cd_weekly_routes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_route_stops_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "cd_locais"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_series: {
        Row: {
          local_id: string
          sigla: string
          ultimo: number
        }
        Insert: {
          local_id: string
          sigla: string
          ultimo?: number
        }
        Update: {
          local_id?: string
          sigla?: string
          ultimo?: number
        }
        Relationships: []
      }
      cd_simulacao_estoque: {
        Row: {
          atualizado_em: string
          local_id: string
          produto_id: number
          quantidade: number
        }
        Insert: {
          atualizado_em?: string
          local_id: string
          produto_id: number
          quantidade?: number
        }
        Update: {
          atualizado_em?: string
          local_id?: string
          produto_id?: number
          quantidade?: number
        }
        Relationships: []
      }
      cd_simulacoes_removidas: {
        Row: {
          operacao_id: string
          removido_em: string
          vm_id: number
        }
        Insert: {
          operacao_id: string
          removido_em?: string
          vm_id: number
        }
        Update: {
          operacao_id?: string
          removido_em?: string
          vm_id?: number
        }
        Relationships: []
      }
      cd_vm_estados: {
        Row: {
          operacao_id: string
          status: string
          verificado_em: string
          vm_id: number
        }
        Insert: {
          operacao_id: string
          status: string
          verificado_em: string
          vm_id: number
        }
        Update: {
          operacao_id?: string
          status?: string
          verificado_em?: string
          vm_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "cd_vm_estados_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: true
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_vm_estados_eventos: {
        Row: {
          fonte: string
          id: string
          operacao_id: string
          status: string
          status_anterior: string | null
          verificado_em: string
        }
        Insert: {
          fonte?: string
          id?: string
          operacao_id: string
          status: string
          status_anterior?: string | null
          verificado_em: string
        }
        Update: {
          fonte?: string
          id?: string
          operacao_id?: string
          status?: string
          status_anterior?: string | null
          verificado_em?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_vm_estados_eventos_operacao_id_fkey"
            columns: ["operacao_id"]
            isOneToOne: false
            referencedRelation: "cd_operacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_weekly_route_days: {
        Row: {
          dia_semana: number
          route_id: string
          sessao_id: string
        }
        Insert: {
          dia_semana: number
          route_id: string
          sessao_id: string
        }
        Update: {
          dia_semana?: number
          route_id?: string
          sessao_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_weekly_route_days_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "cd_weekly_routes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cd_weekly_route_days_sessao_id_fkey"
            columns: ["sessao_id"]
            isOneToOne: true
            referencedRelation: "cd_motorista_testes"
            referencedColumns: ["id"]
          },
        ]
      }
      cd_weekly_routes: {
        Row: {
          created_at: string
          created_by: string
          geral_id: string | null
          id: string
          responsavel_id: string
          revisao: number
          semana_inicio: string
          tipo: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by: string
          geral_id?: string | null
          id?: string
          responsavel_id: string
          revisao?: number
          semana_inicio: string
          tipo: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          geral_id?: string | null
          id?: string
          responsavel_id?: string
          revisao?: number
          semana_inicio?: string
          tipo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_weekly_routes_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "equipe_operacao_cd"
            referencedColumns: ["user_id"]
          },
        ]
      }
      cd_weekly_routes_audit: {
        Row: {
          acao: string
          ator: string
          created_at: string
          dados: Json
          id: string
          route_id: string
        }
        Insert: {
          acao: string
          ator: string
          created_at?: string
          dados: Json
          id?: string
          route_id: string
        }
        Update: {
          acao?: string
          ator?: string
          created_at?: string
          dados?: Json
          id?: string
          route_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cd_weekly_routes_audit_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "cd_weekly_routes"
            referencedColumns: ["id"]
          },
        ]
      }
      demandas_contagem: {
        Row: {
          apelido: string | null
          aplicados: Json
          atualizado_em: string
          codigo: string
          contagens: Json
          criado_em: string
          finalizado_em: string | null
          id: string
          iniciado_em: string | null
          itens: Json
          local_id: number
          local_nome: string
          operador: string | null
          origem_id: string | null
          parte_de: string | null
          status: string
          tipo: string
          titulo: string
        }
        Insert: {
          apelido?: string | null
          aplicados?: Json
          atualizado_em?: string
          codigo: string
          contagens?: Json
          criado_em?: string
          finalizado_em?: string | null
          id?: string
          iniciado_em?: string | null
          itens?: Json
          local_id: number
          local_nome: string
          operador?: string | null
          origem_id?: string | null
          parte_de?: string | null
          status?: string
          tipo?: string
          titulo: string
        }
        Update: {
          apelido?: string | null
          aplicados?: Json
          atualizado_em?: string
          codigo?: string
          contagens?: Json
          criado_em?: string
          finalizado_em?: string | null
          id?: string
          iniciado_em?: string | null
          itens?: Json
          local_id?: number
          local_nome?: string
          operador?: string | null
          origem_id?: string | null
          parte_de?: string | null
          status?: string
          tipo?: string
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "demandas_contagem_origem_id_fkey"
            columns: ["origem_id"]
            isOneToOne: false
            referencedRelation: "demandas_contagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demandas_contagem_parte_de_fkey"
            columns: ["parte_de"]
            isOneToOne: false
            referencedRelation: "demandas_contagem"
            referencedColumns: ["id"]
          },
        ]
      }
      equipe_operacao_cd: {
        Row: {
          ativo: boolean
          atualizado_em: string
          atualizado_por: string | null
          atualizado_por_email: string | null
          criado_em: string
          criado_por: string
          criado_por_email: string | null
          desativado_em: string | null
          email: string
          modelo: string
          nome: string
          perfil: string
          placa: string
          telefone: string
          user_id: string
        }
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          atualizado_por?: string | null
          atualizado_por_email?: string | null
          criado_em?: string
          criado_por: string
          criado_por_email?: string | null
          desativado_em?: string | null
          email: string
          modelo?: string
          nome: string
          perfil: string
          placa?: string
          telefone?: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          atualizado_por?: string | null
          atualizado_por_email?: string | null
          criado_em?: string
          criado_por?: string
          criado_por_email?: string | null
          desativado_em?: string | null
          email?: string
          modelo?: string
          nome?: string
          perfil?: string
          placa?: string
          telefone?: string
          user_id?: string
        }
        Relationships: []
      }
      equipe_operacao_cd_eventos: {
        Row: {
          acao: string
          detalhes: Json
          gestor_email: string | null
          gestor_id: string
          id: string
          ocorrido_em: string
          user_id: string
        }
        Insert: {
          acao: string
          detalhes?: Json
          gestor_email?: string | null
          gestor_id: string
          id?: string
          ocorrido_em?: string
          user_id: string
        }
        Update: {
          acao?: string
          detalhes?: Json
          gestor_email?: string | null
          gestor_id?: string
          id?: string
          ocorrido_em?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipe_operacao_cd_eventos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "equipe_operacao_cd"
            referencedColumns: ["user_id"]
          },
        ]
      }
      erros_app: {
        Row: {
          apelido: string | null
          codigo: string | null
          id: string
          mensagem: string
          ocorrido_em: string
          rota: string | null
          stack: string | null
          user_agent: string | null
          versao: string | null
        }
        Insert: {
          apelido?: string | null
          codigo?: string | null
          id?: string
          mensagem: string
          ocorrido_em?: string
          rota?: string | null
          stack?: string | null
          user_agent?: string | null
          versao?: string | null
        }
        Update: {
          apelido?: string | null
          codigo?: string | null
          id?: string
          mensagem?: string
          ocorrido_em?: string
          rota?: string | null
          stack?: string | null
          user_agent?: string | null
          versao?: string | null
        }
        Relationships: []
      }
      indicadores_acuracidade: {
        Row: {
          acurados: number | null
          ano: number
          atualizado_em: string
          divergencias: number | null
          mes: number
          sku: number | null
          tipos: number | null
          total_cd: number | null
          total_vm: number | null
        }
        Insert: {
          acurados?: number | null
          ano: number
          atualizado_em?: string
          divergencias?: number | null
          mes: number
          sku?: number | null
          tipos?: number | null
          total_cd?: number | null
          total_vm?: number | null
        }
        Update: {
          acurados?: number | null
          ano?: number
          atualizado_em?: string
          divergencias?: number | null
          mes?: number
          sku?: number | null
          tipos?: number | null
          total_cd?: number | null
          total_vm?: number | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      cd_abastecimento_ajuste_confirmar: {
        Args: { p_op: string }
        Returns: undefined
      }
      cd_abastecimento_ajuste_iniciar: {
        Args: {
          p_antes: Json
          p_escopo: string
          p_op: string
          p_referencia: Json
          p_user: string
        }
        Returns: boolean
      }
      cd_abastecimento_autorizado: {
        Args: { p_local: string; p_user: string }
        Returns: boolean
      }
      cd_abastecimento_conferir: {
        Args: {
          p_aceitar: boolean
          p_codigo: string
          p_contagens: Json
          p_op: string
          p_revisao: number
          p_user: string
        }
        Returns: Json
      }
      cd_abastecimento_confirmar: {
        Args: { p_nome: string; p_op: string }
        Returns: undefined
      }
      cd_abastecimento_contar_produto: {
        Args: {
          p_aceitar: boolean
          p_quantidade: number
          p_ticket: string
          p_user: string
        }
        Returns: Json
      }
      cd_abastecimento_encerrar_local: {
        Args: { p_local: string; p_user: string }
        Returns: boolean
      }
      cd_abastecimento_enviar: {
        Args: { p_escopo: string; p_op: string; p_user: string }
        Returns: boolean
      }
      cd_abastecimento_fechar_caixa: {
        Args: {
          p_codigo: string
          p_op: string
          p_revisao: number
          p_user: string
        }
        Returns: Json
      }
      cd_abastecimento_fechar_caixa_parcial: {
        Args: {
          p_ciente: boolean
          p_codigo: string
          p_op: string
          p_revisao: number
          p_user: string
        }
        Returns: Json
      }
      cd_abastecimento_ler_caixa: {
        Args: {
          p_codigo: string
          p_id: string
          p_local: string
          p_position?: Json
          p_user: string
        }
        Returns: Json
      }
      cd_abastecimento_manifesto: { Args: { p_op: string }; Returns: Json }
      cd_abastecimento_ocorrencia: {
        Args: {
          p_id: string
          p_local: string
          p_motivo: string
          p_position?: Json
          p_user: string
        }
        Returns: string
      }
      cd_abastecimento_preparar: {
        Args: { p_op: string; p_user: string }
        Returns: Json
      }
      cd_abastecimento_recebimento_completo: {
        Args: { p_op: string }
        Returns: boolean
      }
      cd_abastecimento_validar_produto: {
        Args: {
          p_adicionar: boolean
          p_barcode: string
          p_codigo: string
          p_id: string
          p_nome: string
          p_op: string
          p_produto: number
          p_user: string
        }
        Returns: Json
      }
      cd_abastecimento_validar_produto_versao: {
        Args: {
          p_adicionar: boolean
          p_barcode: string
          p_codigo: string
          p_id: string
          p_nome: string
          p_op: string
          p_produto: number
          p_revisao: number
          p_user: string
        }
        Returns: Json
      }
      cd_ativar_aparelho: {
        Args: { p_ator: string; p_id: string; p_nome: string; p_token: string }
        Returns: undefined
      }
      cd_avancar_abastecimento: {
        Args: {
          p_acao: string
          p_ator: string
          p_cmd: string
          p_dados: Json
          p_hash: string
          p_op: string
          p_revisao: number
        }
        Returns: Json
      }
      cd_avancar_transporte: {
        Args: {
          p_acao: string
          p_ator: string
          p_cmd: string
          p_hash: string
          p_op: string
          p_revisao: number
        }
        Returns: Json
      }
      cd_caixa_pendencia_decidir: {
        Args: {
          p_acao: string
          p_ator: string
          p_id: string
          p_motivo: string
          p_rota?: string
        }
        Returns: undefined
      }
      cd_cancelamento_iniciar: {
        Args: {
          p_dados: Json
          p_gestor: string
          p_motivo: string
          p_nome: string
          p_original: Json
          p_referencia: Json
          p_vm: number
        }
        Returns: Json
      }
      cd_cancelamento_resultado: {
        Args: {
          p_erro?: string
          p_estado: string
          p_tentativa: number
          p_vm: number
        }
        Returns: undefined
      }
      cd_catalog_claim: { Args: never; Returns: Json }
      cd_catalog_finish_task: {
        Args: { p_erro?: string; p_id: number; p_lease: string }
        Returns: undefined
      }
      cd_catalog_start: { Args: never; Returns: string }
      cd_claim_print: {
        Args: { p_impressora: string; p_token_hash: string }
        Returns: Json
      }
      cd_copiar_semana: {
        Args: {
          p_actor: string
          p_member?: string
          p_tipo: string
          p_week: string
        }
        Returns: number
      }
      cd_erro_operacional_decidir: {
        Args: {
          p_causa: string
          p_email: string
          p_estado: string
          p_gestor: string
          p_id: string
          p_motivo: string
          p_responsavel: string
        }
        Returns: undefined
      }
      cd_erro_separacao_registrar: {
        Args: { p_op: string }
        Returns: undefined
      }
      cd_finish_print: {
        Args: {
          p_erro?: string
          p_impressora: string
          p_job: string
          p_ok: boolean
          p_token_hash: string
        }
        Returns: undefined
      }
      cd_gestao_abastecer_simulacao: {
        Args: {
          p_ator: string
          p_cmd: string
          p_hash: string
          p_motivo: string
          p_nome: string
          p_op: string
          p_revisao: number
        }
        Returns: Json
      }
      cd_gestao_etapa: {
        Args: {
          p_ator: string
          p_cmd: string
          p_etapa: string
          p_hash: string
          p_motivo: string
          p_op: string
          p_revisao: number
          p_rota?: string
        }
        Returns: Json
      }
      cd_gravar: {
        Args: {
          p_acao: string
          p_aparelho: string
          p_ator: string
          p_cmd: string
          p_dados: Json
          p_gestor: boolean
          p_hash: string
          p_liberada?: boolean
          p_motivo?: string
          p_op: string
          p_responsavel?: string
          p_revisao: number
        }
        Returns: Json
      }
      cd_incluir_loja_pedido: {
        Args: {
          p_actor: string
          p_date: string
          p_hash: string
          p_location: number
          p_name: string
          p_plan: string
          p_sessao: string
        }
        Returns: string
      }
      cd_locais_sincronizar_operacoes: { Args: never; Returns: undefined }
      cd_motorista_criar_rota_local: {
        Args: {
          p_data: string
          p_gestor: string
          p_hash: string
          p_local: Json
          p_motorista: Json
          p_nome: string
        }
        Returns: Json
      }
      cd_motorista_decidir_saida: {
        Args: {
          p_aprovar: boolean
          p_gestor: string
          p_id: string
          p_motivo: string
        }
        Returns: undefined
      }
      cd_motorista_embarcar_loja: {
        Args: {
          p_actor: string
          p_comando: string
          p_date: string
          p_driver: string
          p_em: string
          p_manifesto: Json
          p_route: string
          p_sessao: string
          p_stop: string
        }
        Returns: undefined
      }
      cd_motorista_iniciar_trajeto: {
        Args: {
          p_ator: string
          p_comando: string
          p_em: string
          p_sessao: string
        }
        Returns: undefined
      }
      cd_motorista_manifesto: { Args: { p_sessao: string }; Returns: Json }
      cd_motorista_operacoes_da_carga: {
        Args: { p_sessao: string }
        Returns: {
          aparelho: string | null
          atualizado_em: string
          criado_em: string
          criado_por: string
          dados: Json
          data_rota: string
          etapa: string
          id: string
          liberada: boolean
          local_id: string
          local_nome: string
          original: Json
          posse_ate: string | null
          pronto_em: string | null
          responsavel: string | null
          revisao: number
          rota: string
          rota_local_sessao: string | null
          simulacao: boolean
          simulacao_request: string | null
          sync: Json
          sync_ate: string | null
          sync_lock: string | null
          teste: boolean
          teste_sessao: string | null
          vm_id: number
        }[]
        SetofOptions: {
          from: "*"
          to: "cd_operacoes"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      cd_motorista_preparar_teste: {
        Args: {
          p_data: string
          p_gestor: string
          p_hash: string
          p_local: Json
        }
        Returns: Json
      }
      cd_motorista_registrar: {
        Args: {
          p_action: string
          p_actor: string
          p_at: string
          p_code: string
          p_date: string
          p_details: Json
          p_driver: string
          p_event: string
          p_op: string
          p_route: string
          p_stop: string
        }
        Returns: Json
      }
      cd_motorista_relatar_descarga: {
        Args: {
          p_ator: string
          p_id: string
          p_motivo: string
          p_op: string
          p_sessao: string
        }
        Returns: Json
      }
      cd_motorista_rotas_saidas: { Args: never; Returns: Json }
      cd_motorista_saida_estado: { Args: { p_sessao: string }; Returns: Json }
      cd_motorista_simular_geral: {
        Args: { p_evento: string; p_payload: Json; p_sessao: string }
        Returns: Json
      }
      cd_motorista_solicitar_saida: {
        Args: { p_ator: string; p_motivo: string; p_sessao: string }
        Returns: Json
      }
      cd_motorista_vincular_rota_local: {
        Args: {
          p_gestor: string
          p_op: string
          p_revisao: number
          p_sessao: string
        }
        Returns: undefined
      }
      cd_ocorrencia_criar: {
        Args: {
          p_ator: string
          p_caixa: string
          p_dados: Json
          p_id: string
          p_motivo: string
          p_op: string
          p_sessao: string
          p_tipo: string
        }
        Returns: Json
      }
      cd_ocorrencia_decidir: {
        Args: {
          p_acao: string
          p_ator: string
          p_caixa?: string
          p_destino?: string
          p_evento: string
          p_id: string
          p_motivo: string
        }
        Returns: Json
      }
      cd_ocorrencia_localizacao: {
        Args: { p_ator: string; p_id: string; p_position: Json }
        Returns: undefined
      }
      cd_ocorrencias_listar: { Args: never; Returns: Json }
      cd_publicar_dia_semana: {
        Args: {
          p_actor: string
          p_day: number
          p_hash?: string
          p_route: string
        }
        Returns: string
      }
      cd_registrar_estado_vm: {
        Args: { p_em: string; p_op: string; p_status: string; p_vm: number }
        Returns: Json
      }
      cd_rota_encerrar: {
        Args: { p_ator: string; p_motivo: string; p_sessao: string }
        Returns: Json
      }
      cd_rota_lojas_pendentes: { Args: { p_sessao: string }; Returns: number }
      cd_rota_reabrir: {
        Args: { p_ator: string; p_motivo: string; p_sessao: string }
        Returns: undefined
      }
      cd_rota_resumo: { Args: { p_sessao: string }; Returns: Json }
      cd_rotas_resumos: { Args: never; Returns: Json }
      cd_salvar_dia_semana: {
        Args: {
          p_actor: string
          p_day: number
          p_member: string
          p_revision: number
          p_stops: Json
          p_tipo: string
          p_week: string
        }
        Returns: string
      }
      cd_salvar_local: {
        Args: {
          p_ator: string
          p_endereco: string
          p_id: string
          p_lat: number
          p_lng: number
        }
        Returns: undefined
      }
      cd_simulacao_abastecer: {
        Args: { p_nome: string; p_op: string; p_user: string }
        Returns: undefined
      }
      cd_simulacao_abastecer_sem_extras: {
        Args: { p_nome: string; p_op: string; p_user: string }
        Returns: undefined
      }
      cd_simulacao_cancelar: {
        Args: { p_actor: string; p_motivo: string; p_op: string }
        Returns: undefined
      }
      cd_simulacao_criar: {
        Args: {
          p_actor: string
          p_dados: Json
          p_data: string
          p_detail: Json
          p_lines: Json
          p_nome: string
          p_request: string
        }
        Returns: Json
      }
      cd_simulacao_sincronizar: { Args: { p_op: string }; Returns: Json }
      cd_sync_lock: { Args: { p_lock: string; p_op: string }; Returns: boolean }
      cd_token_aparelho: { Args: { p_id: string }; Returns: string }
      equipe_criar_perfil: {
        Args: {
          p_email: string
          p_gestor: string
          p_gestor_email: string
          p_nome: string
          p_perfil: string
          p_user_id: string
        }
        Returns: undefined
      }
      equipe_criar_perfil_com_dados: {
        Args: {
          p_email: string
          p_gestor: string
          p_gestor_email: string
          p_modelo: string
          p_nome: string
          p_perfil: string
          p_placa: string
          p_telefone: string
          p_user_id: string
        }
        Returns: undefined
      }
      equipe_definir_ativo: {
        Args: {
          p_ativo: boolean
          p_gestor: string
          p_gestor_email: string
          p_user_id: string
        }
        Returns: undefined
      }
      equipe_editar_perfil: {
        Args: {
          p_gestor: string
          p_gestor_email: string
          p_nome: string
          p_perfil: string
          p_user_id: string
        }
        Returns: undefined
      }
      equipe_editar_perfil_com_dados: {
        Args: {
          p_gestor: string
          p_gestor_email: string
          p_modelo: string
          p_nome: string
          p_perfil: string
          p_placa: string
          p_telefone: string
          p_user_id: string
        }
        Returns: undefined
      }
      equipe_registrar_evento: {
        Args: {
          p_acao: string
          p_gestor: string
          p_gestor_email: string
          p_user_id: string
        }
        Returns: undefined
      }
      operador_cd_ativo: {
        Args: never
        Returns: {
          nome: string
          perfil: string
          user_id: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
