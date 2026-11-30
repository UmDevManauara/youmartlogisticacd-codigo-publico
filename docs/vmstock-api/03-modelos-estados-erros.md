# Dados, estados, filtros e regras operacionais

## Demanda nativa

**T/A.** A listagem e o detalhe usam objetos com os campos abaixo. Nem todos precisam aparecer em toda resposta: a listagem do teste continha `client` e `user`; o detalhe não os devolveu naquele caso.

| Campo | Uso observado/recomendado |
|---|---|
| `id` | ID externo da demanda; persistir como identidade. |
| `created_at`, `updated_at` | Timestamps VM; guardar com fuso/origem, converter só na exibição. |
| `status` | Situação da demanda como negócio, distinta da separação. |
| `separate_status` | `pending`, `in_separation`, `separated`. |
| `display_mode` | Modo de exibição configurado; o código reconhece `only_item`. |
| `items_count` | Contador de itens; no teste de 2 unidades de um produto era 1, não 2. |
| `separate_items_count` | Contador de itens processados; não representa diretamente soma de unidades. |
| `distribution_center` | CD da demanda. |
| `client` | Cliente, quando presente. |
| `location` | Local da entrega, incluindo ID e nome no teste. |
| `machine` | Instalação/máquina exibida ao operador. |
| `supply_category` | Categoria de abastecimento da demanda. |
| `user` | Usuário associado à demanda, quando presente. Não confundir com quem fechou cada caixa. |
| `routes` | Rotas retornadas pelo VM. Não equivalem automaticamente às rotas do Youmart Geral. |

**A.** O parser de `PickList` também referencia `asset_number` e `total_weight`. A presença de uma chave no parser não garante que ela apareça na resposta da conta atual.

**P.** Vincular por IDs de demanda, local, produto e linha. Um nome de condomínio é informação de apresentação. Manter o vínculo da data da operação Youmart separado de `created_at`: a conferência posterior continua associada à rota original, como definido no produto.

## Produto da demanda

**T/A.** `/pick_lists/{id}/items` retorna uma lista. O objeto observado contém:

```json
{
  "id": 1085260045,
  "pick_list_id": 6002293,
  "quantity": 2,
  "packing_quantity": null,
  "separated": false,
  "separated_quantity": null,
  "mobile_app": null,
  "planogram_item": {"physical_locators": []},
  "category": {"id": 56421,"name": "Bebidas Não Alcoólicas"},
  "good": {
    "id": 1993984,
    "name": "Coca Cola Zero 1,5 lts",
    "weight": "<valor recebido>",
    "fractionable": false,
    "unit": "<valor recebido>",
    "image_url": "<URL recebida>",
    "barcodes": ["<código recebido>"]
  },
  "packing": {"id": 2030,"name": "Packing com 6","quantity": 6,"unit": "<valor recebido>"}
}
```

O exemplo preserva os campos/IDs relevantes do teste e substitui valores não necessários por placeholders. A lista de localizadores é ilustrativa. Não é uma resposta integral reproduzível.

### Categorias e packs

**T/A.** A API nativa **já entrega `category.id` e `category.name` por item**. No nosso futuro fluxo conectado, essa é uma fonte direta para agrupamento. O mock antigo usa catálogo separado porque a picklist da API pública consultada antes não trazia essa coluna. Não apagar esse fallback dos exemplos offline só porque o endpoint nativo contém a categoria.

Categoria do produto e categoria de abastecimento são conceitos diferentes. O filtro de abastecimento escolhe demandas; a categoria do item organiza produtos dentro delas.

`packing.quantity` é uma conversão de embalagem cadastrada no VM, não o número de caixas físicas Youmart. No teste, o produto possuía packing de 6, mas foram registradas 2 unidades. Isso não prova a regra de arredondamento, sobra de pack ou edição de embalagens em outros cenários. A decisão operacional de enviar bebidas por pack ou em caixa continua na gestão Youmart.

### Quantidades e identidade

`quantity` é o pedido atual devolvido pelo VM; `separated_quantity` é o total separado. `separated=false` e `separated_quantity=null` ocorreram antes do registro; depois, `true` e `2`.

**P.** Salvar um snapshot original da demanda ao importá-la. No teste feito pelo app oficial, uma solicitação 3 → separação 2 alterou o `quantity` público para 2 após finalizar. Reconsultar apenas o estado final pode perder a informação do que foi inicialmente solicitado. Guardar separadamente: solicitado original, revisões autorizadas, separado, falta e conteúdo de cada caixa.

Uma mesma mercadoria pode ter mais de uma linha/posição. Não colapsar por `good.id` antes de definir a alocação: a escrita nativa utiliza `item.id`. Scanner pode encontrar várias linhas do mesmo código; deve oferecer escolha ou uma regra determinística de alocação, sem duplicar quantidade.

## Três eixos de estado

| Eixo | Exemplos | Autoridade |
|---|---|---|
| Demanda VM | `confirmed`, `applied`, `cancelled`; `pending` na API pública | VM |
| Separação VM | `pending`, `in_separation`, `separated` | VMstock |
| Operação Youmart | caixa aberta/fechada, estoque pronto, coletado, em rota, entregue, conferido | Youmart |

**T.** Separação concluída no VM não significa `applied`. Nosso teste permaneceu `confirmed/pending=true`, e o total físico não diminuiu na finalização. O cancelamento posterior da demanda manteve o histórico de separação e mudou `status` para `cancelled`.

**P.** Não usar `separate_status=separated` como sinal de entrega no caminhão nem como baixa oficial de abastecimento. Não sobrescrever um status real do VM com o status local de uma caixa.

## Experiência e ações encontradas

**A**, em telas, viewmodels e modelos:

- Três listas de demandas: a separar, em separação e separadas; busca e ordem por data.
- Filtros de categoria de abastecimento, rotas, localização e período aplicados em memória; o conjunto completo exibido depende das demandas recebidas.
- Detalhe prévio dos produtos antes de iniciar.
- Modo lista e modo item a item; leitura por câmera e leitor que funciona como teclado.
- Filtros/ordem de produtos por categoria, peso e localizadores/canaleta; pesquisa de código/nome.
- Itens separados têm quantidade e atribuição de dispositivo quando disponível.
- Alteração ou cancelamento da separação do item antes da finalização; diálogo de confirmação final.
- Tratamento de quantidade insuficiente e possibilidade de cancelar itens indicados por erro do servidor.
- Peso/unidade para produtos fracionáveis; há textos de g, kg, ml e L. Conversões e arredondamentos precisam de validação própria.

`get_canFinishSeparation` gerou pseudocódigo com branches inconsistentes; **a condição exata desse getter não foi usada como regra comprovada**. As respostas reais do endpoint confirmam a exigência de iniciar e de registrar todos os itens.

## Faltas, excessos e conflitos

**T, pelo app oficial:** em um teste anterior 3 unidades solicitadas e 2 separadas reduziram a reserva em 1, sem alterar o total físico. No teste nativo do nosso cliente foi registrado o total já revisado de 2; ainda falta testar a divergência pelo nosso cliente.

**A:** há `insufficient_stock_dialog`, `cancelListExceedSeparation`, `finishFailedWithCode` e leitura de `ids` na resposta de falha. Essas peças indicam tratamento específico, mas não comprovam todo o protocolo ou todos os códigos HTTP.

**P.** Validar separadamente: zero explícito, falta parcial, excesso, fracionáveis, produto excluído da demanda, demanda alterada no VM durante a separação e demanda cancelada por outro usuário. Uma falta deve ser uma decisão confirmada, não a interpretação automática de ausência de registro.

## Erros observados e interpretação

| Evidência | Interpretação segura |
|---|---|
| 401 com token público em chamada nativa | Não foi obtida sessão válida por essa combinação. |
| 500 nas tentativas antigas de item | Não comprova sucesso; reler o item. O contrato dessas tentativas estava incorreto. |
| 404 nos PATCH/PUT de item | Não correspondem ao método de gravação observado no APK. |
| 422 ao finalizar sem iniciar | Estado inválido, confirmado por mensagem de negócio. |
| 422 ao finalizar com item pendente | Registro incompleto, confirmado por mensagem de negócio. |
| 201 no registro correto | Registro criado; confirmamos o estado com GET. |
| 200 ao finalizar corretamente | Confirmado depois nas APIs pública e nativa. |

Timeout ou conexão interrompida não significam que a gravação falhou. Consultar antes de reenviar; não repetir cegamente POST de separação ou finalização.
