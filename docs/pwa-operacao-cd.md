# PWA e operação do CD — implementação de 19/10/2026

Esta versão substitui o armazenamento exclusivamente demonstrativo por um fluxo compartilhado no backend do **Youmart Logística**. O emulador anterior continua isolado em `/separacao/?demo=1`. Uma falha de backend nunca carrega exemplos na operação real.

## Uso

### Link de instalação para a equipe

Em **Operação do CD → Acessos da equipe → Apps PWA**, **App Separação** copia o link público `/separacao/instalar.html` da mesma origem do painel. **App Motorista** e **App Abastecedor** permanecem desabilitados como “Em breve”. Se o navegador bloquear a área de transferência, a modal oferece o link para cópia manual.

A página pública mostra apenas instalação e instruções para Android, iPhone/iPad e computador: não exige login nem consulta as APIs operacionais. O botão nativo aparece quando o navegador disponibiliza `beforeinstallprompt`; nos demais casos, as instruções do menu continuam disponíveis. O app instalado abre a entrada normal do Separação, não esta página de instruções.

Os arquivos-fonte ficam em `pwa-repositor/public/instalar.html` e `instalar.js`; gerar com `npm run build:pwa`. O service worker mantém a página de instalação separada do cache da entrada do app. Validação local: `node pwa-repositor/scripts/test-install-page.mjs` após o build (Playwright, Edge no Windows), além de `npx tsc --noEmit` e `npm run build`.

### Picklists VM

Em **Operação do CD → Picklists VM**, a lista vem do VMstock pelo aparelho ativo. Mostra demandas confirmadas ainda não abastecidas, incluindo a separar, em separação e separadas, nessa ordem. Filtros por loja/ID, categoria de abastecimento e estado; atualização em foco e a cada 30 segundos. O indicador de PWA consulta o Logística independentemente da data da operação.

**Enviar ao PWA** mostra os produtos, a data da rota e o nome da rota. Importa preservando o snapshot original e libera explicitamente pela gestão; não inicia a separação no VM. Demandas já importadas usam a operação existente. Listas iniciadas/concluídas no app nativo ficam disponíveis para consulta, mas não são reiniciadas por este fluxo.

**Criar picklist de demanda** usa a API pública VM com `VMPAY_TOKEN` apenas no servidor. Selecionar instalação por ID e categoria, consultar sugestão e revisar quantidades. Sugestão: `max(0, PAR - saldo atual)` dos itens físicos ativos, sem alternativos e sem produtos marcados para ignorar geração automática. PAR/saldo ausentes ou fracionados são informados como excluídos; não são substituídos por zero. A sugestão local não equivale a reproduzir o algoritmo proprietário completo do VM. As regras do VM permanecem ativas na criação, sem `skip_rules`.

A prévia é somente leitura. Ao criar, o servidor relê o planograma/saldos/cadastro, confere o fingerprint e limita os itens às linhas e quantidades revisadas. Uma demanda aberta na mesma instalação/categoria bloqueia a criação. O UUID da solicitação fica em `notes` no VM para reconhecer reenvios após perda da resposta; não há retry automático de POST. Criar pode alterar reservas de mercadorias, mas não aciona `restock`, ajuste de estoque ou início de separação. A nova demanda continua dependendo de envio explícito ao PWA.

Contrato consultado no ZIP fornecido: `registries/installations/pick_list_status_strategy_default.html`, `current_planogram.html`, `registries/product.html` e `supply_category.html`. Consultas reais de leitura confirmaram a credencial pública, os campos, a paginação de produtos e o planograma da Youmart CD; testes de escrita do novo fluxo usam provedor isolado. Não foram criadas demandas reais para validar a implementação desta aba.

### Celular e emulador local com dados reais

O acesso local real usa `pwa-repositor/scripts/serve-real.mjs`. Definir `CD_BACKEND_URL` com a **origem HTTPS publicada do Logística**, executar `npm run build:pwa` e `npm --prefix pwa-repositor run serve:real`. O servidor escuta apenas em `127.0.0.1:5190`; um túnel HTTPS permite abrir essa porta no celular. O emulador (`npm --prefix pwa-repositor run emulator`) usa a mesma porta.

O aplicativo é servido localmente, mas `/api/pwa/*` é encaminhado ao backend do Logística. Login, autorização, Vault, comandos e sincronização com VMstock continuam no servidor remoto. Cookies HttpOnly são preservados; origem de mutações é validada antes do encaminhamento. Não copiar service role ou credenciais VM para o PWA. O servidor verifica a API remota na inicialização e recusa páginas de login da hospedagem, publicação desatualizada e endereços sem API; erros nunca carregam exemplos.

Esse acesso trabalha nos registros reais. Não se usam interceptações do Playwright nem o modo `--interactive` dos testes. Links antigos com `demo=1` são redirecionados para a entrada real. Se o backend publicado ainda não tiver `/api/pwa/*`, atualizar a publicação antes de liberar o link ao operador.

1. O gestor cria os acessos em **Operação do CD → Acessos da equipe**. Separadores e repositores ativos entram no PWA com e-mail/senha; contas da gestão continuam no Youmart Geral.
2. No primeiro acesso, o operador nomeia o aparelho e escaneia/cola a ativação do VMstock. O nome é enviado no login nativo; confirmar a identificação exibida pelo VM no primeiro teste real desta versão. O código de ativação não é persistido no navegador.
3. Na gestão, importar uma demanda ainda não iniciada no VM, definir data/rota e revisar o plano de caixa/pack. A importação somente consulta o VM. A data da rota fica na operação; os eventos guardam as datas reais.
4. O plano contém a lista geral e o filtro de bebidas. Produtos podem mudar entre caixa/pack antes de liberar. Quantidade por pack, quantidade de packs e responsável são editáveis. **Memorizar envio** salva a preferência por ID do produto, junto com o plano, na mesma transação. Embalagens do VM ajudam a preencher quantidades; não se deduz embalagem pelo nome do produto.
5. Liberar para o PWA. O operador assume a demanda online; a posse vincula usuário/aparelho e impede outra separação simultânea do mesmo local em outro aparelho. O gestor pode devolver ao pool, com motivo, preservando caixas e progresso.
6. Abrir caixa, contar produtos, fechar e emitir etiqueta. Fotos vêm de `good.image_url`, têm ampliação e fallback; sem rede a imagem pode ficar indisponível. Os produtos são ordenados por categoria/quantidade, com alternativa por nome.
7. O código definitivo é reservado no servidor: iniciais do local + seis dígitos, contínuo entre demandas. Caixas provisórias offline podem receber itens, mas não emitir etiqueta até a reserva do código. Caixa fechada não é alterada pelo contador; reimpressão mantém o mesmo código.
8. Concluir as caixas no PWA. Packs são preparados na gestão. A operação só chega a **Estoque pronto / aguardando coleta** após todos os packs tratados e confirmação de `finish_separation` no VM. A coleta bloqueia edições. O abastecimento da loja permanece separado.

## Segurança e consistência

- Transporte VM compatível com Cloudflare Workers: `redirect: "manual"` e rejeição de qualquer 3xx, sem seguir redirecionamentos com a credencial. `redirect: "error"` é recusado pelo Workers antes de enviar a requisição (documentação: https://developers.cloudflare.com/workers/runtime-apis/request/). A falha de ativação agora diferencia conexão, status HTTP e resposta inválida; os logs guardam apenas método, recurso sem query, status/tipo e duração. Nunca registrar URL completa, QR, token ou corpo de ativação. O código permanece somente em memória após falha para não obrigar nova leitura e é limpo no sucesso.

- API própria: `/api/pwa/*`, interceptada em `src/server.ts`. Cookies de sessão HttpOnly, SameSite, sem tokens VM no cliente. Mutação exige cabeçalho próprio e origem compatível.
- Cada chamada revalida usuário e perfil ativo no backend. A gestão revalida token/papel no Youmart Geral; o cliente não escolhe o papel.
- Credenciais VM são criptografadas pelo Supabase Vault. As seis tabelas `cd_*` têm RLS e acesso restrito à service role. Funções de credenciais/gravação não são executáveis por anon/authenticated.
- Comandos usam UUID, hash, revisão esperada e recibo transacional. Repetir um comando após perder a resposta não cria outra caixa nem reaplica a alteração. Preferência de embalagem e auditoria acompanham a mesma gravação.
- O bloqueio de posse dura três minutos e é renovado pelo aparelho responsável. Expiração não permite outro usuário assumir silenciosamente; a gestão precisa transferir. A retomada renova a posse antes de reenviar o rascunho.
- A sincronização nativa tem mutex com renovação. Soma todas as caixas por **ID da linha VM**, persiste intenção/checkpoints, lê o resultado antes de repetir um envio e bloqueia divergências externas. São até seis alterações por lote; o próximo ciclo retoma o restante.
- A demanda original fica preservada. Requisições nativas disponíveis aqui: login, consultas, iniciar separação, registrar/remover quantidade e finalizar separação. Não há método de abastecimento ou ajuste de estoque neste adaptador. A separação real pode alterar reservas conforme o comportamento do VM.

## Offline e atualização

O IndexedDB guarda rascunho e fila por usuário. A retomada offline permite trabalhar numa demanda já assumida, usando identificação previamente validada por até 24 horas; a validação no servidor continua obrigatória para transmitir qualquer alteração. Novo login pode ser feito sem apagar a fila. Um conflito oferece exportação do rascunho e carregamento explícito da versão da gestão; não há sobrescrita automática.

A comunicação entre telas usa eventos de versão e consultas periódicas: SSE para o PWA, atualização em foco/reconexão e fallback de 15 s; gestão consulta a cada 10 s. O SSE verifica versões no banco a cada 2 s. **Não é uma implementação validada do Socket.IO interno do VM.** As leituras de reconciliação detectam alterações nativas no ciclo de sincronização.

O service worker armazena somente o aplicativo/arquivos estáticos. `/api/` nunca entra no cache. Recarregar busca a versão atual do HTML, com fallback offline; atualizar os arquivos não apaga rascunhos. O envio pendente depende do app aberto e conectado; não existe promessa de sincronizar com o app fechado.

## Validação desta implementação

- Testes automatizados do domínio/caixas e do contrato nativo com provedor falso, incluindo somatório entre caixas, respostas perdidas na quantidade/finalização e conflitos externos.
- Navegador com os componentes reais da gestão e PWA, provedor HTTP falso: liberação, assumir, duas caixas/cinco unidades, resposta perdida com reenvio idempotente, recarga offline com IndexedDB/service worker e chegada a estoque pronto.
- SQL real do backend: Vault, permissões, recibos, revisão, sequência entre demandas, bloqueio por local/aparelho e plano/preferência atômicos. Todas as linhas temporárias dos testes foram revertidas.
- Nenhuma requisição de escrita ao VM foi feita para validar esta implementação. Os testes nativos antigos permanecem documentados em `docs/vmstock-api/` e nos relatórios anteriores.

## Gestão: acompanhamento acrescentado nesta etapa

O detalhe da operação permite consultar o conteúdo e o responsável de cada caixa, ampliar o acompanhamento com um histórico paginado e reimprimir a etiqueta sem entrar como operador. A reimpressão usa uma tela isolada do PWA: recebe a sessão do gestor por mensagem entre janelas da mesma origem e revalida o papel no backend. Nenhuma credencial é colocada na URL; as consultas não alteram a sequência das caixas.

O filtro **Precisam de atenção** destaca erros, conflitos e resultados incertos de sincronização. Uma contagem ainda em andamento não é apresentada como falta encerrada. A revisão de uma caixa exige motivo e só fica disponível antes da finalização nativa, respeitando a trava do backend. O motivo também aparece ao abastecedor no PWA e permanece registrado no histórico.

O histórico lê os eventos existentes e identifica os operadores, inclusive perfis desativados. A importação e a confirmação nativa de estoque pronto são apresentadas com suas datas próprias. Não foram inseridos eventos ou operações fictícias no banco para preencher a tela.

## Limites explícitos

- Ainda falta validar ponta a ponta **esta nova versão** com o login real do usuário, um QR de teste e demanda isolada. Os testes com provedor falso não substituem essa validação.
- A data/rota é informada na importação. A leitura automática das rotas do Youmart Geral ainda não está ligada a esta nova tela; não há aproximação de nomes para associar locais: o ID do local vem da demanda VM.
- Importação de produtos fracionáveis é bloqueada para não arredondar silenciosamente. Adicionar um novo produto à demanda VM e conciliar uma separação já finalizada não foram implementados.
- Finalização nativa é irreversível neste fluxo. Não se reabre uma caixa finalizada no VM sem conciliação; uma finalização de resultado incerto também bloqueia revisão até consultar o resultado.
- Trajeto, entrega e conferência da loja ficam para o futuro PWA das rotas. A aba Rota registra apenas coleta nesta versão; Conferência explicita que aguarda integração.
- Impressão usa o diálogo do navegador; Bluetooth/USB direto para impressora não está implementado. Desinstalar/limpar dados do navegador pode apagar rascunhos ainda não enviados.

## Arquivos e build

Frontend mobile em `pwa-repositor/`; backend em `src/lib/cd/`; gestão em `src/features/picklist-cd/cd-management.*`; migração aditiva `drizzle/migrations/0008_pwa_cd.sql`.

```sh
npm --prefix pwa-repositor install
npm --prefix pwa-repositor test
npm run build:pwa
npm run build
```

`build:pwa` copia o artefato para `public/separacao/`. Esses arquivos gerados são versionados para o build do Lovable não depender da instalação de um segundo projeto. Sempre executar esse comando ao alterar o PWA. O script só substitui a pasta gerada identificada pelo próprio marcador.

Teste de navegador: gestão Vite em 5180, PWA preview em 5185 e `node pwa-repositor/scripts/test-connected-api.cjs`. Ele intercepta o provedor e não usa credenciais reais. Testes antigos do emulador devem acessar `?demo=1`.

## Refinamento dos itens 2, 3 e 4

- Fotos com carregamento discreto e fallback; confirmações breves ao abrir/fechar caixa e concluir.
- Resumo compacto informa a caixa atual e quantos produtos ainda precisam de conferência, sem alterar o bloqueio das caixas fechadas.
- Painel de sincronização distingue a fila local, a confirmação pendente do VM e as separações finalizadas. Retornar ao app dispara atualização também via visibilitychange.
- Validação no navegador usa provedor simulado, incluindo queda de rede e retorno; não constitui teste de estoque real.

## Fluxo de caixas na aba Separando

Após escolher a loja em separação, o app abre a lista de caixas. O nome da loja fica centralizado no topo, com contador discreto de produtos restantes; cada linha compacta mostra código, unidades e estado da caixa. Criar uma caixa ou continuar a caixa aberta leva à lista compartilhada de produtos restantes.

Uma caixa permanece aberta por vez. Voltar à lista não fecha nem descarta a caixa. Ao fechar, o conteúdo é protegido e a etiqueta é exibida; retornar à lista permite criar a próxima caixa. O ícone de etiqueta fica desativado nas caixas abertas. Caixas fechadas permitem consultar conteúdo e etiqueta, preservando o código em reimpressões. Códigos provisórios continuam aguardando confirmação para impressão.

Os comandos de contagem, revisão, sincronização e fila offline são os existentes. A finalização da loja continua exigindo produtos concluídos e nenhuma caixa aberta. O relatório de separações concluídas é mantido.

Teste do fluxo conectado: `node pwa-repositor/scripts/test-separating-box-flow.cjs` com o preview do PWA na porta 5185. Usa somente um provedor HTTP isolado e verifica divisão de produto em duas caixas, saldo restante, etiquetas, recarregamento offline e finalização.
