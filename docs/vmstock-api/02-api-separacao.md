# Contrato observado da API de separação

Base: `https://vmpay.vertitecnologia.com.br/api/v1/vmstock_app`.

As URLs deste documento omitem a credencial. Nos testes válidos ela foi enviada em **`access_token` na query**. É a credencial de ativação VMstock, não o token da API pública. Os testes com o token público retornaram 401 ou 500; 500 não demonstra autenticação válida.

## Endpoints

| Método | Caminho relativo à base | Finalidade | Evidência |
|---|---|---|---|
| POST | `/login` ou `/login/` | Ativar/autenticar o dispositivo | T/A; sem `name` no teste |
| GET | `/pick_lists` | Buscar as demandas disponíveis à ativação | T/A |
| GET | `/pick_lists/{pickListId}` | Ler estado e resumo de uma demanda | T/A |
| GET | `/pick_lists/{pickListId}/items` | Ler os produtos dessa demanda | T/A |
| POST | `/pick_lists/{pickListId}/start_separation` | Iniciar a separação | T/A |
| POST | `/pick_lists/{pickListId}/items/{itemId}` | Registrar/alterar a quantidade separada | T/A; alteração posterior ainda não testada |
| DELETE | `/pick_lists/{pickListId}/items/{itemId}` | Desfazer o registro de separação de um item | A; não testado |
| DELETE | `/pick_lists/{pickListId}/cancel_items` | Desfazer separação dos itens informados | A; não testado |
| POST | `/pick_lists/{pickListId}/finish_separation` | Finalizar a separação | T/A |

O POST na coleção `/items`, sem ID no caminho, não corresponde à chamada montada pelo app: as tentativas antigas resultaram em 404/500. PATCH/PUT no membro também não foram a chamada correta. **Não reutilizar esses ensaios como contrato.**

## Consultas

`SeparationRepository.fetchPickLists` e `fetchPickListItems` adicionam `per_page=10000`. Isso comprova o valor solicitado pelo cliente, **não** que o servidor sempre devolva 10 mil registros ou não aplique teto/paginação. A consulta inicial sem esse parâmetro retornou 75 demandas; não interpretar esse número como total geral.

O repositório não monta filtros de data/rota/loja nessas consultas. `PickListListViewmodel` aplica filtros sobre a lista recebida, em memória. Portanto, filtros mostrados na UI não são automaticamente parâmetros aceitos pela API.

Não foram identificados nesses métodos: ETag, cursor de alterações, chave de idempotência, versão do registro ou `If-Match`. Não presumir que não existam no servidor; eles não aparecem no contrato do cliente examinado.

## Iniciar

```http
POST /api/v1/vmstock_app/pick_lists/{pickListId}/start_separation?access_token=<TOKEN>
```

Sem corpo de negócio encontrado na chamada. No teste, `{}` funcionou: HTTP 200 e `{}` na resposta. Uma leitura posterior confirmou `separate_status=in_separation`.

Não foi testado reiniciar uma separação já em andamento, iniciar de dois aparelhos, iniciar uma cancelada nem iniciar uma concluída. Essa chamada não comprova uma trava exclusiva da loja por usuário.

## Registrar o produto: contrato que resolveu o teste

```http
POST /api/v1/vmstock_app/pick_lists/{pickListId}/items/{itemId}?access_token=<TOKEN>
Content-Type: application/json
```

```json
{
  "pick_list_item": {
    "quantity_was": 0,
    "quantity_new": 2
  }
}
```

`itemId` é o **ID da linha da picklist**, não o ID do produto, do planograma ou da caixa Youmart. O teste utilizou linha `1085260045`, produto `1993984`, demanda `6002293`.

**T.** Resposta HTTP 201:

```json
{
  "id": 21021450,
  "separate_pick_list_id": "<ID retornado pelo VM>",
  "pick_list_item_id": 1085260045,
  "quantity_was": 0,
  "quantity_new": 2,
  "status": "separated"
}
```

O campo `separate_pick_list_id` está representado por placeholder; usar o valor recebido, sem confundi-lo com o ID externo da demanda. A resposta também continha timestamps e `mobile_app_key_id`. O `id` retornado identifica um registro de separação, diferente da linha da demanda.

A leitura posterior de `/items` confirmou:

```json
{
  "id": 1085260045,
  "pick_list_id": 6002293,
  "quantity": 2,
  "separated": true,
  "separated_quantity": 2
}
```

**A/H.** A função `separateItem` recebe quantidade anterior e nova, e é usada também pela edição de itens. Os nomes sugerem atualização do total separado, não incremento simples. No cenário testado só se comprovou **0 → 2**. Antes de implementar 2 → 3, 2 → 1, 0 → 0 ou distribuição em várias caixas, validar essas transições. O uso de `quantity_was` pode participar de uma checagem de concorrência; isso ainda não foi comprovado.

Não enviar uma chamada por caixa com `quantity_was=0` e somente a quantidade da caixa seguinte: isso pode substituir a contagem anterior. O PWA precisa consolidar a quantidade do produto na demanda antes de sincronizar.

## Desfazer um registro de item

**A.** `deleteSeparatedItem` monta:

```http
DELETE /api/v1/vmstock_app/pick_lists/{pickListId}/items/{itemId}
```

`deleteListSeparatedItems` monta DELETE em `/cancel_items` e cria um mapa `pick_list_items_id` a partir da lista recebida. O pseudocódigo mostra dois mapas separados, um com autenticação e outro com IDs; a correspondência exata entre query e corpo no DELETE deve ser confirmada por captura/teste antes de implementar. Também não está comprovado o efeito após finalização.

Esses endpoints desfazem **separação de itens**. Não confundir com cancelar a demanda inteira, que foi feito pela API pública documentada e libera sua reserva.

## Finalizar

```http
POST /api/v1/vmstock_app/pick_lists/{pickListId}/finish_separation?access_token=<TOKEN>
```

**A/T.** Sem corpo de negócio. O POST sem corpo retornou 200 com uma chave `message`. O app não manda a lista de caixas nem os produtos no corpo desta função: o servidor utiliza os registros enviados antes.

**T.** Validações observadas:

| Situação | HTTP | Resultado |
|---|---|---|
| Ainda não iniciada | 422 | Exige que a picklist esteja “em separação”. |
| Iniciada, mas item não registrado | 422 | Exige que todos os itens estejam separados. |
| Iniciada e único item registrado com 2 unidades | 200 | Finalização aceita. |

Após sucesso: VMstock mostra `separate_status=separated` e `separate_items_count=1`. A API pública mostra `status=confirmed`, `pending=true`, `separate_status=separated`.

**A.** O tratamento de erro do app também extrai `statusCode`, `error` e `ids`; há uma tela de estoque insuficiente e uma ação para cancelar separação dos IDs retornados. O formato completo e as condições desse erro não foram exercitados; não assumir um código HTTP específico para insuficiência só pela existência dessa tela.

## Efeito no estoque e cancelamento dos testes

Na criação da demanda, 3 unidades foram reservadas. Ao editar a demanda para 2 via API pública, a reserva caiu em 1. O registro/finalização nativos feitos depois utilizaram essas 2 unidades.

| Momento, produto 1993984/CD 2313 | Total físico | Reservado |
|---|---:|---:|
| Antes de criar o teste | 2.804 | 564 |
| Depois de criar com 3 | 2.804 | 567 |
| Depois de editar para 2 | 2.804 | 566 |
| Antes da finalização nativa | 2.804 | 566 |
| Depois da finalização nativa | 2.804 | 566 |
| Depois de cancelar o teste | 2.804 | 564 |

O teste 0 → 2, com demanda já editada para 2, não mede como a finalização nativa trata uma falta. Essa divergência foi observada em outro teste pelo app oficial (3 solicitadas → 2 separadas), descrito em [modelos e estados](03-modelos-estados-erros.md).

Cancelar a demanda inteira foi feito com **DELETE da API pública** `/api/v1/machines/51634/installations/147025/pick_lists/{id}`. É um cancelamento de negócio, preservando histórico; não é exclusão SQL nem ajuste `quantity_delta`.

Evidências: [efeito da edição pública](../teste-api-efeito-6002293.json), [finalização nativa](../teste-finalizacao-vmstock-6002293.json), [desfazimento](../desfazimento-testes-vm-2026-10-19.json). A indicação antiga de “contrato desconhecido” nesses ensaios deve ser lida cronologicamente: foi superada no teste bem-sucedido da chamada nativa, não pela edição pública.
