# PWA Motorista

## Pedidos pertencem à viagem, não ao motorista

A coleta, o contador de lojas e o manifesto usam somente pedidos ativos vinculados ao identificador exato da rota selecionada. Ter o mesmo motorista ou a mesma loja em dois dias não transfere pedidos entre viagens. Lojas que estão apenas no planejamento, sem pedido ativo para a viagem, não aparecem na coleta nem bloqueiam a saída. Pedidos vinculados que ainda estão em separação permanecem visíveis e bloqueados para embarque até ficarem prontos.

Pedidos atrasados ficam na gestão até o gestor escolher explicitamente uma nova rota, com o mesmo motorista ou outro. A reprogramação preserva a data original da operação para auditoria; o vínculo passa a apontar para a nova viagem. Carga já coletada exige o fluxo de retorno/transferência autorizado. Pedidos aplicados/cancelados no VM sem coleta não entram na carga; volumes fisicamente coletados continuam sendo acompanhados.

Migração `0031_cd_manifesto_vinculo_explicito.sql`: alinha manifesto e pendências de encerramento com os pedidos vinculados, removendo pendências artificiais do planejamento. Não reprograma pedidos nem altera caixas. Cenários SQL em `supabase/driver-explicit-route.test.sql`, `driver-active-manifest.test.sql` e `reschedule-uncollected.test.sql` são executados em transação revertida.

## Coleta antes das entregas e saída incompleta

Durante a coleta, o menu superior contém somente **Escolher rota**, **Pedir liberação de rota** e **Atualizar**. O pedido de liberação fica indisponível sem conexão, com registros pendentes de envio, sem carga embarcada ou enquanto aguarda decisão/já está liberado. Após iniciar o trajeto, o menu oferece **Escolher rota**, **Registrar ocorrência** e **Atualizar**; o registro também aparece no submenu da loja ainda não concluída. O motorista não consulta o histórico de ocorrências: essa análise permanece no painel da gestão. Orientações ativas de retorno e ações de recebimento de transferências continuam ligadas às cargas. **Sair** aparece apenas na tela de escolha de rota.

O motorista vê primeiro a coleta e a conferência de volumes por loja, sem endereços ou navegação. As entregas só aparecem após confirmação da saída pelo servidor, limitadas às lojas e caixas efetivamente transportadas. Os registros locais continuam em IndexedDB e a consulta em segundo plano mantém o andamento.

No embarque, cada loja mostra o total de caixas e os códigos das etiquetas. **Confirmar embarque** registra todas as caixas daquela loja de uma vez, sem câmera, com motorista/data/hora. Exige conexão e confirmação do servidor. A RPC `cd_motorista_embarcar_loja` (`0027_cd_embarque_por_loja.sql`) trava a rota e as operações, compara o manifesto exibido com o atual e registra os eventos de carga na mesma transação. Mudanças na lista, separação incompleta ou packs sem etiqueta recusam o conjunto inteiro. Repetir a confirmação não duplica caixas/eventos. QR/manual permanecem na descarga, com validação por loja e por caixa.

Uma caixa faltante, uma loja com pedido ativo sem carga ou uma separação não pronta bloqueiam a saída. O motorista, conectado e sem registros por sincronizar, informa um motivo e solicita liberação. Em **Gestão de Rotas → Revisar saída**, o gestor confere o manifesto, informa o motivo e aprova ou recusa. A decisão registra responsável/data/motivo e vale somente para aquele manifesto; alterar a carga exige nova aprovação. Clientes antigos também são bloqueados pela trigger no banco.

A saída do caminhão é atômica (`cd_motorista_iniciar_trajeto`), não entra na fila offline e não exibe sucesso antecipado. A entrega parcial autorizada conclui apenas os volumes transportados e preserva a pendência dos volumes faltantes. A rota não aceita novos vínculos ou coletas após iniciar o trajeto.

**Publicação:** aplicar `drizzle/migrations/0014_cd_driver_departure.sql` em uma transação **antes** de publicar backend/PWA. A migração é aditiva, não altera linhas operacionais e inclui a versão correspondente da RPC de eventos. Não publicar apenas o JavaScript: as funções de aprovação e as travas são obrigatórias. Fontes SQL: `supabase/driver-departure.sql` e `supabase/driver-workflow.sql`.

Testes: `node scripts/test-driver-departure-sql.mjs` executa PostgreSQL isolado via PGlite (dependência instalada em pasta temporária indicada no script), sem credenciais nem alterações no banco real. `node scripts/test-driver-pwa.mjs` valida o fluxo no navegador com backend simulado.

Instalação: `/motorista/instalar.html`. O botão PWA Motorista em Acessos da equipe abre somente essa página. O ícone instalado abre `/motorista/index.html`.

## Identidade e rotas

Durante os testes, o PWA usa exclusivamente o Auth do Logística e valida `equipe_operacao_cd.perfil=motorista` e `ativo=true` em cada chamada. O motorista é cadastrado em Acessos da Equipe → Equipe das Rotas, com placa/modelo, email e senha próprios. O e-mail lógico pode ser reutilizado em outros perfis; o Auth local usa um alias interno por perfil. Senhas e inativação afetam apenas este backend. Cookies HttpOnly próprios separam o PWA do login do gestor.

As rotas são criadas manualmente em Gestão de Rotas. As separações são vinculadas manualmente à rota escolhida, sem importar/atribuir rotas automaticamente do Geral. `GERAL_OPERATIONAL_ENABLED=false` e o bloqueio do bridge impedem chamadas operacionais ao Geral. Somente o login de gestor do painel permanece como antes, conforme esclarecimento do usuário; os cadastros dos PWAs não o utilizam.

O seletor do motorista mostra exclusivamente rotas de **hoje em America/Manaus**: não mostra antigas nem futuras, mesmo que continuem abertas ou em trânsito. O servidor filtra a listagem pelo dia e recusa abrir uma rota de outra data; o aparelho também filtra a lista salva offline. A virada do dia retorna ao seletor do novo dia. Pendências antigas permanecem na gestão, sem movimentação ou encerramento automático.

Rotas finalizadas hoje continuam disponíveis no seletor para consultar a lista de lojas confirmadas. O topo informa quantas lojas ainda faltam; registros offline ainda não confirmados não contam como entrega concluída. Na etapa de entregas, as lojas aparecem em linhas verticais compactas, com mapa (Google Maps/Waze) ao lado do nome e detalhes da loja em atendimento recolhíveis. Quando todas as lojas terminam, o botão de finalizar fica visível. Somente o encerramento confirmado pelo servidor mostra o topo verde **Rota finalizada**; encerramentos com pendências mantêm indicação própria. A lista final marca entregas confirmadas e distingue lojas fechadas por ocorrência.

Registros já salvos offline não são apagados pela troca do dia. Podem ser reenviados com seus identificadores e data originais, sujeitos às validações existentes; falhas permanecem na fila. O seletor oferece **Sincronizar registros** antes de permitir outra rota. A regra diária limita a consulta da rota, sem bloquear silenciosamente o reenvio histórico da fila.

Os dados das caixas e GPS ficam no Logística, em `cd_motorista_cargas` e `cd_motorista_eventos`. A confirmação de embarque fixa a carga ao motorista/parada/data. As tabelas são restritas a service_role. A RPC `cd_motorista_registrar` trava a operação, valida a posse, aplica a etapa e grava recibo/auditoria na mesma transação. Reenviar o mesmo evento não duplica caixas nem avança a revisão.

Pedidos aplicados, cancelados ou indisponíveis no VM que não possuem caixas efetivamente coletadas ficam fora da carga do motorista. Seus dados e vínculos históricos são preservados. Um pedido encerrado externamente depois da coleta continua visível para tratativa: uma mudança no VM não pode esconder mercadoria já transportada. A mesma regra vale no manifesto SQL, na liberação de saída e no cálculo das lojas pendentes para encerrar a rota (`0026_cd_manifesto_pedidos_ativos.sql`). Separações ativas ainda não prontas e lojas planejadas sem carga continuam bloqueando a saída, conforme a regra de aprovação existente.

## Fluxo

1. Rota diária e quantidade de volumes, sem produtos.
2. Conferir os códigos listados por loja e tocar em **Confirmar embarque**, sem leitura de etiquetas.
3. Todas as caixas da loja entram na etapa coletado, com confirmação atômica. Outra confirmação não soma novamente.
4. Finalizar coleta coloca as cargas embarcadas em trânsito. Saída incompleta exige aprovação da gestão. Loja sem embarque permanece pendente.
5. Chegada à loja registra check-in na rota local. Descarregamento exige ler as caixas coletadas da carga selecionada.
6. Concluir entrega captura GPS atual. Confirma proximidade quando distância + precisão <= 200m e precisão <= 100m. Sem ponto cadastrado, GPS indisponível/impreciso ou fora do raio, exige justificativa e minutos decorridos (0 a 720). Não aceita horário da entrega antes da chegada.
7. Entrega parcial permanece pendente em trânsito. Somente todas as caixas previstas concluem a operação. A parada local conclui depois que todas as operações prontas daquela parada foram entregues, usando o horário da última entrega.

Carga com packs ainda fora de caixas etiquetadas fica bloqueada para revisão da gestão; packs não são silenciosamente ignorados na contagem.

## Offline e reenvio

Service Worker mantém apenas a interface estática, com rede primeiro ao abrir. IndexedDB preserva a última rota e fila ordenada. Leituras offline são provisórias e indicadas como aguardando sincronização. O servidor revalida motorista/rota/caixa no reenvio. Mudança de rota não transfere uma carga já carregada. Eventos recusados ficam preservados com o erro; não são descartados automaticamente. A conta pode ser reconectada em Ver pendências, usando o mesmo motorista.

O Logística salva a entrega antes de atualizar a parada local. O campo legado `geral_pendente` funciona como outbox para o simulador local; não há envio ao Geral no modo atual. O aplicativo e a gestão mostram quando a confirmação continua pendente. Não existe garantia de execução em segundo plano com o PWA fechado.

## Gestão

Gestão de Locais lê/escreve `cd_locais` no Logística: endereço e ponto da entrada de descarga, mapa e raio de 200m. Os locais são derivados das separações reais no VM; o CD foi inicializado com os dados já observados, sem consulta remota. Endereços/coordenadas editados são preservados. A busca de endereço é acionada pelo usuário (Nominatim); o mapa usa OpenStreetMap com atribuição. Alterações possuem auditoria local em `cd_locais_eventos`.

Na modal de Transporte, Conferência do motorista mostra contagem, pendências, distância/precisão do GPS e justificativas. Os eventos também aparecem no histórico da operação.

## Backend e validação

`supabase/driver-workflow.sql` contém o esquema aplicado no backend do Logística. `supabase/driver-workflow.test.sql` testa a RPC com fixtures em uma transação revertida. `supabase/isolated-logistics.sql` adiciona os dados de caminhão/telefone à equipe e os locais/auditoria locais. A integração antiga com a Edge Function do Geral foi pausada; reconectar exigirá validar os vínculos e migrar conscientemente os cadastros locais.

Comandos locais:

```text
npx tsc --noEmit
npm run build
node scripts/test-driver-location.mjs
node scripts/test-driver-pwa.mjs
node scripts/test-driver-today.mjs
npm --prefix pwa-repositor test -- tests-backend/driver-api.test.ts
```

O teste de navegador usa API simulada e verifica instalação/login, QR errado/repetido, persistência offline, reenvio, descarga, entrega e layout móvel. O teste de localização valida raio/precisão/data Manaus. Ainda é necessário o teste físico autenticado com motorista, câmera e GPS reais; o PWA antigo não foi removido.

## Rota local com separação real (fluxo atual)

Em Gestão de Rotas, o gestor escolhe o dia, nome da rota e um motorista ativo cadastrado no próprio Logística. Para este teste, a loja é Youmart CD. O cadastro e o vínculo VM da loja são lidos do banco local.

Uma separação real sem rota pode ser adicionada pela própria modal de Separação (escolhendo um dia e uma rota disponível) ou pelo card em Gestão de Rotas. O vínculo usa a coluna `rota_local_sessao`, mantendo `teste=false`, o identificador VM positivo, produtos, contagens, dados originais e data da demanda. Não cria caixas fictícias nem reabre demandas concluídas. Depois da primeira caixa coletada, a rota não pode mais ser trocada/removida silenciosamente.

A separação ocorre no PWA existente, com criação de caixas, impressão das etiquetas e sincronização real com o VM. As mesmas operações continuam nas abas de Separação, Transporte e Abastecimento. O PWA Motorista recebe essas caixas reais quando prontas.

Somente o destino das mensagens de rota/chegada/entrega é local. O vínculo é copiado para `cd_motorista_cargas.teste_sessao`, então o envio usa `cd_motorista_simular_geral` e permanece fora do Geral. O sincronizador VM não bloqueia `rota_local_sessao`: há um teste específico comprovando o envio normal das quantidades e da conclusão da separação ao provedor VM simulado. O teste SQL em `driver-local-routes.test.sql` confirma o vínculo/removibilidade antes da coleta, preservação dos dados, transporte em outra data e progressão normal para entrega.

O motorista pode usar o QR de conexão da rota ou o email/senha cadastrados no Logística. O servidor valida esse acesso local e utiliza sua rota local do dia quando houver. Sem rota, mostra uma lista vazia; não consulta rotas do Geral. O aplicativo mostra “ROTA LOCAL — Separação real no VM; chegada e entrega não são enviadas ao Geral”. O restante dos aplicativos do Geral continua usando suas rotas originais.

## Teste isolado somente do motorista (implementação anterior)

O acesso da interface a esse cenário anterior foi substituído pela Gestão de Rotas. Seus registros e funções foram preservados para auditoria. Esse cenário preparava uma rota do dia com duas caixas fictícias, com cadastro exato da loja lido apenas para consulta (UUID `c2deb727-6a55-45f5-a295-30099bb82c1a`).

O QR de conexão concede acesso temporário ao teste, sem senha de produção. O token fica apenas em memória na tela de gestão e em cookie HttpOnly no celular; no banco fica só o hash. A URL usa fragmento e o PWA remove esse fragmento ao abrir. O gestor pode encerrar o acesso. Gerar novamente o link invalida o anterior, mantendo o mesmo teste e seus registros.

O mesmo PWA, endpoint de eventos, validações de carga/GPS e RPC `cd_motorista_registrar` processam o teste. As operações têm `teste=true`, `teste_sessao` fixada e identificador VM negativo. A fila usa o mesmo payload de chegada/entrega da produção, mas a carga marcada como teste só pode chamar `cd_motorista_simular_geral`, que grava esse JSON em `cd_motorista_test_outbox` e atualiza a parada simulada localmente. Não há chamada de escrita ao Geral. Um parâmetro `testMode` enviado pelo cliente não altera o destino: quem define é o registro do servidor.

As operações de teste são excluídas das listas normais e negadas pelos endpoints normais de operação e sincronização VM. O painel do teste mostra códigos QR, andamento e cada mensagem que seria enviada ao Geral. Dados e auditoria permanecem no Logística ao encerrar.

O esquema está em `supabase/driver-test-mode.sql` (aplicado no Logística). Em instalação nova, aplique o esquema base, o esquema de teste e a definição atualizada da RPC base. `supabase/driver-test-mode.test.sql` percorre o fluxo completo em transação revertida e confere isolamento, payload idêntico e repetição sem duplicação. Os testes de API também verificam que uma sessão de teste não faz chamadas ao Geral e que um link inválido não utiliza silenciosamente uma sessão de produção.
