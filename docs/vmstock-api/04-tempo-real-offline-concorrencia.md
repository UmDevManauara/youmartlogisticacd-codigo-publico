# Tempo real, concorrência, scanner e offline

## Eventos em tempo real

**A.** `CommonRepository.processSocketChannel` utiliza o canal/evento `pick-list-separation`. `SocketProcessor` usa Socket.IO, com transporte `websocket`, configuração de conexão/reconexão e emissão `join`. Há handlers para `connect`, `connect_error`, `connect_timeout`, `error`, `disconnect` e `pushing-offline`.

`SeparationSocketService` referencia:

| Campo de evento | Uso encontrado |
|---|---|
| `type` | Diferencia `pick_list_item` e `pick_list`. |
| `id` | Identidade do item/demanda; há conversão/parsing numérico. |
| `status` | Mudança de estado. |
| `quantity` | Quantidade de evento do item. |

O viewmodel reage a item `separated`/`canceled`, atualiza estado local e mostra aviso de alteração por outro usuário. Eventos de picklist são tratados para mudança de estado e saída da tela. A UI possui aviso de sincronização em tempo real desconectada.

Não foram comprovados ao vivo: host do socket da conta, autenticação do socket, payload exato do `join`, escopo dos eventos, IDs usados no evento, garantia de ordem, replay nem retenção. **Não implementar o protocolo só com os quatro nomes de campos.** Uma URL `/socket.io` encontrada em biblioteca, isoladamente, também não prova o caminho configurado do servidor.

**A/H.** Há timeout, contador de tentativas, atraso e teto na reconexão. O pseudocódigo reconstruiu expressões de potência com branches inconsistentes: não documentamos uma fórmula exata de backoff. `SocketProcessor` e `SeparationSocketService` têm mecanismos distintos de conexão; precisam ser lidos em conjunto.

**P.** Evento deve invalidar/refazer a consulta necessária, não ser a única fonte de verdade. Depois de reconectar, recarregar demanda e itens. Sem socket, oferecer atualização por consulta e deixar claro o estado de conexão. Não considerar falta de evento como prova de que outro usuário não editou.

## O que isso diz sobre exclusividade

O aplicativo prevê atualizações de “outro usuário”. Logo, sua existência **não comprova** bloqueio exclusivo de uma demanda. Um POST de início bem-sucedido também não demonstrou exclusividade.

**P.** O Youmart deve implementar seu próprio vínculo entre demanda/loja e responsável, com trava no backend, validade/renovação e transferência auditada pelo gestor. O VM pode continuar sendo alterado externamente; a trava Youmart não bloqueia o aplicativo oficial. Reconciliar o estado VM antes de finalizar.

`quantity_was` é uma pista de controle de concorrência. Antes de confiar nesse comportamento, testar duas leituras com mesma quantidade anterior e gravações sequenciais. Não presumir que o servidor rejeite automaticamente a segunda.

## Scanner

**A.** Existem scanner de câmera, listener de teclado/leitor físico e `BarcodeInputService`. O serviço tem debounce e normalização de texto. A regex recuperada contém uma lista de caracteres permitidos, incluindo letras, dígitos e alguns sinais; não interpretar todo código como EAN numérico.

No modo item há aviso para concluir o item atual antes de avançar e aviso de código não encontrado. No modo lista há busca na lista visível e mensagem para conferir demanda/filtros. Um código pode estar na demanda, mas não na lista filtrada que a UI está exibindo.

**P.** Manter busca manual quando câmera não for permitida. Distinguir QR de ativação, código de produto e código da caixa Youmart: têm significados e validações diferentes. Debounce evita leituras repetidas de câmera; não substitui idempotência de gravação no servidor.

## Offline: há diferença entre os módulos

**A.** No módulo de Visitas foram localizados:

- `WorkingVisit`: cache da visita, status de tarefas, itens zerados e persistência local.
- `PatchService`: fila de alterações com ID, agenda, corpo, horário de enfileiramento e `retryCount`.
- Filas `queued_patches_v1`, `queued_restocks_v1` e `queued_visit_photos_v1`.
- `VisitPhotoService`: arquivos de fotos/base64, fila e retentativas.
- `ConnectivityService`: monitoramento de conectividade e disparo de drenagem das filas.
- Trabalho em segundo plano e sincronização de tarefas; o manifesto declara serviços WorkManager.

As strings de log mostram descarte, retry, limpeza de flags `pendingSync` e tratamento de visitas finalizadas. Isso comprova a presença do mecanismo, não entrega exatamente uma vez, ausência de perda ou quantidade específica de tentativas.

**A/H.** Nos repositórios e viewmodel da **Separação** examinados, as gravações vão diretamente à API, acompanhadas de socket e flags locais de processamento. Não localizamos uma fila durável de comandos de separação equivalente à de Visitas. Não afirmar que “o VMstock inteiro funciona offline” a partir dos caches do outro módulo.

## Política recomendada para o nosso PWA

**P**, ainda não implementada:

1. Guardar em IndexedDB caixas e contagens locais com ID de comando e demanda/linha de origem.
2. Exibir separadamente “salvo neste aparelho” e “confirmado no VM”.
3. Sincronizar operações de uma mesma linha em sequência, usando o último total confirmado como quantidade anterior.
4. Ao sofrer timeout, consultar a linha antes de repetir; comparar com o resultado esperado e tratar conflitos.
5. Finalizar no VM só após todos os comandos confirmados e uma reconsulta dos itens.
6. Em falha da finalização, manter caixas/etiquetas e oferecer retomada; não recriar caixas nem concluir silenciosamente.
7. Bloquear envio de operações antigas se a demanda tiver sido cancelada/aplicada ou concluída fora do nosso app.

Uma leitura que devolve o mesmo total esperado não atribui por si só quem fez a gravação. Para cenários de concorrência, conciliar com nosso log e, quando disponível, o registro de separação retornado pelo VM. Não tratar uma comparação de saldo como garantia universal de idempotência.
