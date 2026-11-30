# Módulo de Visitas e recursos do aparelho

Esta parte amplia o mapa do APK; **não muda o processo atual da Youmart**. O usuário informou que o abastecimento é aplicado loja a loja no VMpay. Nenhuma operação de Visitas foi chamada neste levantamento.

## Capacidades identificadas

O namespace `/api/v1/visitor_app` usa `visitor_access_token`, separado da credencial do modo Separação. O app tem seleção/ativação de modos e telas específicas para:

| Área | Código próprio encontrado |
|---|---|
| Agenda | `SchedulesListViewmodel`, `getScheduledVisits`, pesquisa por data. |
| Visitas | Lista, filtros, cards, estado de visita e relatório. |
| Fotos | Fotos iniciais/finais, associação a checkpoint/mobiliário e envio em fila. |
| Abastecimento | Aplicação de picklist, leitores compatíveis/incompatíveis e QR. |
| Contagem | Quantidade, capacidade, validade, retorno e itens zerados. |
| Checklist | Campos e validação de respostas obrigatórias. |
| Estoque/reposição em prateleira | Tela de tarefa `stocking` e estado local. |
| VMBox | BLE, ações de auditoria/reabastecimento/coleta de caixa. |
| Relatório | Consolidação da visita e das tarefas. |
| Sincronização | Cache, filas de PATCH, abastecimento e fotos. |

Isso é um inventário de funções e fluxos estáticos. A presença de tela ou modelo não comprova habilitação na conta, permissão do operador nem funcionamento com qualquer equipamento.

## Endpoints montados pelo VisitorRepository

Todos abaixo são **A — encontrados no APK; não testados por nós**. Base `https://vmpay.vertitecnologia.com.br/api/v1/visitor_app`.

| Método | Caminho | Parâmetros/corpo encontrados |
|---|---|---|
| POST | `/login/` | Login comum com `access_token` e `name`, modo Visitas. |
| GET | `/scheduled_visits` | `access_token`, `start_date`, `end_date`; formato `yyyy-MM-dd`. |
| GET | `/scheduled_visits/{id}` | Agenda/visitas e dados de checkpoints. |
| PATCH | `/scheduled_visits/{id}` | Corpo construído por `PatchService.buildVisitPatch`. |
| POST | `/restocks` | Corpo com `checkpoint_id`; pode efetivar abastecimento. |
| POST | `/visit_photos` | Envelope `visit_photo` com dados da foto. |

O `{id}` de agenda/visita deve ser resolvido pelo contrato efetivo; não substituí-lo por local, picklist ou caixa. Não extrapolar a semântica apenas pelo nome `scheduled_visits`.

### PATCH de visita

**A.** A montagem em `PatchService` referencia:

```text
checkpoints
  id
  synched_at
  items
    id
    visitor_product_count
    capacity
    expiration_date
    returned_amounts
    vacant_amount
  custom_values
    field_id
    value
  finished
```

Esse esquema é uma organização dos campos recuperados, **não um JSON completo validado**. A hierarquia e obrigatoriedade de cada campo, tipos, formato de validade, enum de motivos de retorno e efeitos de `finished` precisam de confirmação antes de qualquer envio. O modelo de contagem usa informações de categoria de abastecimento e retorno; não reproduzir uma API de inventário apenas com o que a tela mostra.

### Foto

**A.** `postVisitPhoto` monta um envelope `visit_photo` com `checkpoint_id`, `furniture_type_id`, `identification`, `moment` e `image_data`. O serviço local guarda arquivos/base64 e fila com checkpoint, mobiliário, identificação e tentativas. Formato de imagem aceito, limites de tamanho, valores de `moment`, duplicação e recuperação não foram exercitados.

### Abastecimento e BLE

**A.** `postRestock` faz POST com `checkpoint_id` e lê `installation.last_restock` na resposta. O caminho é distinto de `/finish_separation`. `PatchService` mantém uma fila de restocks.

`VisitBleService` contém conexão com timeout, tentativas, notificações e os UUIDs de serviço/característica `0000ffe0-0000-1000-8000-00805f9b34fb` / `0000ffe1-0000-1000-8000-00805f9b34fb`. Há comandos simbólicos `PERFORM_AUDIT_CASH` e `PERFORM_AUDIT_RESTOCK`. UUIDs e nomes de comando não constituem o protocolo completo da VMBox: framing, validação, confirmação e compatibilidade de equipamento não foram reconstruídos nem testados.

**P.** Se futuramente quisermos substituir também esse módulo, tratá-lo como outra etapa de projeto. Fechar caixa, coletar, entregar, conferir e aplicar abastecimento não devem disparar automaticamente a mesma ação sem uma definição operacional explícita.

## Manifesto Android e dependências

**A.** O manifesto do APK declara Android mínimo SDK 27 e alvo 36. `allowBackup=false`, leitura por câmera, acesso à rede, Bluetooth/scan/connect, localização, armazenamento, notificações, wakelock e serviços/tarefas em segundo plano. Alguns têm restrição de versão. O inventário guarda os atributos reais; declaração de permissão não comprova concessão ou uso em tempo de execução.

Foram encontradas bibliotecas Flutter, Google ML Kit de códigos de barras, CameraX, WorkManager, e bibliotecas Dart de Socket.IO, preferências locais, conectividade e BLE. O APK também contém integração com `clarity_flutter` e proteção/licenciamento Pairip/Google Play. Não foi auditado o conteúdo de tráfego de analytics nem inferida coleta de dados a partir da mera presença do SDK.

**P.** O nosso PWA não herda essas permissões nativas. Câmera, impressão, execução em segundo plano e Bluetooth têm outros limites no navegador. A etiqueta e o conteúdo de caixas são recursos Youmart: não foram localizados contratos nativos para criar nossas caixas, imprimir etiquetas Youmart ou gerir packs/caminhões.
