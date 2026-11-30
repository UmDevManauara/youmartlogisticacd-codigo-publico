# Estado externo da picklist

Picklist VM usa o relatório público paginado com `pending_only=true`. Pedidos
separados ainda pendentes de aplicação continuam na lista; aplicados e cancelados
não entram. O VMstock fornece a identificação da loja e os detalhes operacionais.

A Gestão de Mercadoria mantém a jornada local. `cd_vm_estados` registra a última
conferência externa sem mudar produtos, caixas, revisão ou etapa física.

- `applied` antes de `abastecido`: card esmaecido, **Aplicado diretamente pelo VM**.
- `cancelled`: **Cancelado no VM**.
- HTTP 404 no detalhe público: **Não disponível no VM**; não se presume aplicação.
- Timeout, 401, 403, 429, erro de servidor ou contrato inválido preservam o último
  estado confirmado. A indisponibilidade aparece em Informações.

O detalhe de relatório `/pick_lists/{id}` pode omitir `status`. `pending=false`
sozinho não identifica aplicação: resolve-se o pedido pelo relatório filtrado por
`updated_at` e, se necessário, pelo detalhe da máquina/instalação correspondente.

A conferência é reutilizada por até 60 segundos; comandos e reprogramações forçam
uma nova leitura. Nenhum POST/PATCH/DELETE é enviado ao VM nesta reconciliação.

Os registros e eventos são privados e somente service_role pode gravá-los. Uma
resposta antiga não sobrescreve outra mais recente. Triggers impedem alterações
da operação e registros de carga depois de confirmar estado externo terminal;
isso não conclui transporte nem entrega. Operações de teste isoladas são ignoradas.

Migração: `0021_cd_vm_lifecycle.sql`. Testes: `vm-lifecycle.test.ts`,
`supabase/vm-lifecycle.test.sql` e `scripts/test-merchandise-modal.mjs`.

## Histórico de Mercadoria

A aba da Gestão de Mercadoria lista, sem restringir ao dia atual, os pedidos locais cujo estado `applied` ou `cancelled` foi confirmado no VM. Pedidos apenas indisponíveis (404) não são classificados como cancelados ou aplicados.

A lista é compacta, com busca de loja e filtros por rota, situação, período da identificação, diferenças e forma de aplicação. Clicar na linha abre os produtos na modal, incluindo packs, quantidades solicitadas, separadas e conferidas. Linhas com diferenças são destacadas. Falta de conferência não equivale a recebimento zero. A aprovação e a quantidade aplicada por produto não são inferidas da confirmação global de aplicação.

`vm_estado.identifiedAt` vem do evento persistido da última transição para o estado atual. Atualizações periódicas de `checkedAt` não alteram essa data. Não é a data comprovada de aplicação/cancelamento no VM. A interface informa a diferença.

A API atual confirma aplicação no VM sem identificar o aplicativo/operador que realizou a ação. O histórico não atribui uma aplicação ao Logística a partir da conclusão física do abastecimento. O filtro do app fica vazio enquanto não existir registro comprovado de aplicação pelo app.

Migração 0022: `cd_picklist_criadores` guarda a identidade autenticada do criador de novos pedidos criados com sucesso pelo endpoint `demand-create`. Registro recuperado após resposta perdida não é atribuído a quem repetiu a chamada. Pedidos anteriores sem proveniência exibem criador não informado; o separador/importador não é apresentado como criador. A tabela usa RLS, sem acesso anon/authenticated, e é consultada apenas pela API de gestão autenticada.

## Correção da consulta de pedidos abertos

A listagem Picklist VM usa a resposta atual do endpoint nativo `/vmstock_app/pick_lists`, autenticado pelo aparelho ativo. `status=confirmed` é aberto, inclusive `separate_status=separated`; `applied` e `cancelled` são excluídos. A consulta pública adicional deixou de ser obrigatória para renderizar uma lista nativa válida. Erros da lista nativa continuam interrompendo a consulta e nunca são substituídos por dados locais. Estados desconhecidos e locais inválidos falham explicitamente.

Verificação ao vivo em 03/11: as consultas pública e nativa retornaram os mesmos 10 IDs abertos; a nativa incluiu pedidos pendentes, em separação e separados. Nenhuma operação de estoque foi enviada nesta correção.
