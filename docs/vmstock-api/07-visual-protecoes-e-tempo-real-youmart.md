# Visual do VMstock e atualização entre gestão e PWA

Nota de implementação posterior: a análise abaixo é histórica. A nova versão com fotos, autenticação, caixas compartilhadas e fila offline está documentada em [PWA e operação do CD](../pwa-operacao-cd.md).

Complemento do levantamento, em 19/10/2026. Pesquisa estática adicional, sem alterações no PWA, novas ativações ou gravações no VM. As marcas T/A/H/P são as mesmas do [índice](README.md).

## O que podemos reproduzir

Podemos implementar em React/CSS o layout e os comportamentos observados, integrando-os às caixas Youmart. Widgets Flutter compilados não são componentes web reutilizáveis: aproveitar a referência visual e reconstruir a interação no nosso código, mantendo nossa identificação de produto e de aplicativo.

| Referência encontrada no APK | Adaptação para o PWA | Estado atual |
|---|---|---|
| Cards de produto com foto, nome, categoria e quantidade | Miniatura com tamanho fixo, texto legível e quantidade restante em destaque | Nosso card usa ícone; falta foto no modelo/fixture. |
| `AnimatedRoute.fade` usa `FadeTransition` | Entrada suave de tela sem perder scroll/foco | Implementar; duração exata original não foi recuperada. |
| Abas de pendentes e separados | Manter as abas e atualizar seus contadores a partir do mesmo estado | Já existem localmente. |
| Filtros em modal e busca | Preservar filtros ao voltar e o contexto da demanda | Existem parcialmente; revisar a navegação completa. |
| `SuccessScreen`, `AnimatedBuilder`, `_CheckmarkPainter` | Check animado curto após confirmação real | Implementar sem concluir antes da resposta do servidor. |
| `LoadingScreenLock` com blur, shimmer e bloqueio de voltar | Estado “Finalizando…” e bloqueio de clique duplicado | Já há `busy` local; falta ciclo remoto e recuperação de timeout. |
| `CustomNetworkImage`, `CachedNetworkImage` e placeholder | Imagem remota, cache e fallback neutro | Implementar fotos e regras de cache. |
| Avisos de offline/socket desconectado | Separar internet, conexão Youmart e sincronização VM | Hoje o indicador usa `navigator.onLine`, insuficiente para os três estados. |
| Scanner com debounce e leitor de teclado | Evitar repetição de leitura, permitir câmera/manual/leitor | Já há câmera/manual; listener físico global precisa de revisão. |
| Atualização por outro usuário | Atualizar card preservando o que a pessoa está digitando | Não existe sincronização remota no mock. |

**A.** A imagem remota mostra um indicador de progresso durante carregamento; a imagem substituta do app oficial usa `assets/images/primary_logo.png`. No Youmart, usar nossa marca ou ícone neutro. A presença de Shimmer na tela de finalização não prova que cada lista do APK use skeleton.

**P.** Estilo sugerido: superfícies claras, cards compactos com borda sutil, foto de 56–64 px, nome em duas linhas quando necessário, ações fáceis de tocar e animações discretas. Cores de estado em detalhes, mantendo a regra já definida de status separado de rota. A estrutura e o acabamento podem seguir a referência do VMstock com identidade Youmart.

Tempos propostos, não extraídos do APK: 160–220 ms para entrada/modal, feedback de toque imediato e check de sucesso curto. Respeitar `prefers-reduced-motion`. Não animar a tela inteira a cada evento remoto nem mover itens enquanto alguém edita um campo.

## Fotos dos produtos

**T/A.** O endpoint nativo de itens inclui `good.image_url`. A aplicação usa `CustomNetworkImage` com `CachedNetworkImage`, bordas recortadas, indicador de progresso e fallback quando a URL está ausente/falha. As fotos de catálogo não estão todas dentro do APK.

**P.** Extensão de dados no PWA, ainda não aplicada:

```ts
type ProductImage = {
  productId: number;
  imageUrl?: string;
};
```

1. Trazer URL junto do produto na importação, sem uma consulta extra por card.
2. Mostrar miniatura com `object-fit: contain`, dimensões reservadas, carregamento progressivo e `alt` apropriado.
3. Manter ícone/foto substituta se não houver imagem ou ela falhar; não deixar um ícone de imagem quebrada.
4. Oferecer ampliação como ajuda para reconhecer variações; a correspondência de código do produto continua necessária.
5. Verificar domínio, acesso, validade das URLs, tamanho e política de cache antes de prometer disponibilidade offline. Usar cache limitado e expiração; limpar dados privados ao desconectar quando aplicável.
6. Não inserir o token VM na URL da foto nem criar um proxy que busque qualquer endereço recebido do usuário.

O modelo `Product` do mock não tem `imageUrl` e as telas usam um ícone na área `.product-image`. Portanto, possuir `good.image_url` na API não significa que as fotos já estejam conectadas no PWA. Fixtures de fotos e validação no S24 fazem parte da futura implementação.

## Atualização em tempo real: duas origens

Precisamos sincronizar tanto mudanças **Youmart** (caixas, responsável, coleta) quanto mudanças feitas **no VM**, inclusive pelo aplicativo oficial. Uma camada não substitui a outra.

```mermaid
flowchart LR
    A[Gestão Youmart] --> B[Backend autorizado]
    C[PWA do separador] --> B
    B --> D[(Banco Youmart e auditoria)]
    D --> E[Eventos privados após confirmação]
    E --> A
    E --> C
    B --> F[Adaptador VMstock]
    F --> G[API VMstock]
    G -. eventos VM quando validados .-> H[Reconciliação no backend]
    G -. consultas de recuperação .-> H
    H --> D
```

**P — funcionamento proposto:**

1. Uma ação autorizada grava o estado Youmart, sua versão e a auditoria em transação.
2. Depois do commit, um evento avisa os aparelhos e a gestão inscritos no escopo permitido.
3. Cada tela consulta o registro afetado ou aplica um patch validado por versão. Evento é aviso de mudança; banco é a fonte de verdade dos dados Youmart.
4. Um adaptador envia o total separado ao VM e registra confirmação ou conflito. Evento local não deve dizer “sincronizado VM” antes dessa confirmação.
5. Mudanças vindas do VM passam por reconciliação e geram eventos Youmart. Não guardar caixas no VM: esses registros são nossos.

Eventos sugeridos: `responsavel_alterado`, `quantidade_alterada`, `caixa_fechada`, `separacao_confirmada_vm`, `operacao_cancelada`, `coleta_registrada` e `conflito_detectado`. São nomes novos do Youmart, não eventos encontrados no APK.

Envelope mínimo proposto: `eventId`, `operationId`, `version`, `occurredAt`, `type`. Usar contexto autorizado para empresa, rota e loja. Não transmitir tokens nem conteúdos que o motorista não deva acessar. O motorista pode receber os códigos e quantidades de volumes sem receber a lista de produtos; regras de permissão valem no backend e nos canais.

### Transporte dos nossos eventos

O projeto já tem `@supabase/supabase-js` e autenticação pelo Youmart Geral. Uma opção é **Supabase Realtime Broadcast em canais privados**, disparado pelo banco. A documentação recomenda Broadcast para mudanças de banco e descreve a autorização por RLS. [Documentação oficial](https://supabase.com/docs/guides/realtime/subscribing-to-database-changes).

Isso ainda não está configurado para nosso fluxo. O token validado no Youmart Geral não deve ser presumido válido como sessão de um projeto Supabase diferente. Definir autenticação compatível, escopo e políticas dos canais antes de conectar o navegador. Alternativa: gateway autenticado de eventos, se o ambiente de hospedagem suportar conexões persistentes. Nunca publicar canal amplo com informações operacionais para contornar a autenticação.

Presence pode informar quem está com a tela aberta, mas **não é trava de edição**. A exclusividade deve ser uma concessão no banco, com versão/validade e renovação, conferida em cada mutação. Transferência pelo gestor gera auditoria. Perder a conexão não autoriza automaticamente outro aparelho a alterar dados já pendentes de sincronização.

Políticas de acesso a canais podem ser mantidas em cache durante a conexão; revalidar/reconectar ao mudar usuário ou permissão e definir a política de expiração. A autorização da escrita continua sendo conferida em cada chamada ao backend. [Comportamento documentado de autorização](https://supabase.com/docs/guides/realtime/authorization).

### Mudanças no VM

**A.** `SocketProcessor._createSocket` monta transporte `websocket`, `autoConnect=false` e `reconnection=false`. A reconexão é gerenciada pelo serviço de aplicação, não se deve supor que a opção padrão da biblioteca faça todo o trabalho. Há emissão `join` com confirmação e processamento do canal `pick-list-separation`.

Ainda faltam host/configuração, autenticação e escopo do join, eventos reais e teste de reconexão. Os campos extraídos não bastam para conectar um socket de produção com segurança.

**P.** Começar com sincronização por nosso backend e consultas de reconciliação ao VM, compartilhadas por demanda/ativação. Avaliar o socket VM em ensaio específico; mesmo validado, manter a recuperação por consulta. Não abrir um consumidor VM desnecessário por card ou por janela de gestão.

Um consumidor permanente não pode ser presumido dentro de uma função HTTP curta. Usar worker/serviço com ciclo de vida adequado ao ambiente, ou consulta agendada enquanto necessário. Polling é uma alternativa inicial, com limitação de frequência, cache e backoff; nenhum intervalo foi assumido como permitido pelo VM. Dimensionar após confirmar limites.

## Atualização sem confundir o operador

| Situação | Comportamento proposto |
|---|---|
| Gestor libera uma demanda | Aparece no PWA sem F5. |
| Outra pessoa assume | Card mostra responsável; backend recusa nova posse concorrente. |
| Produto/caixa atualizados | Atualizar o trecho afetado, mantendo scroll e edição em curso. |
| Gestor revisa demanda antes da coleta | Mostrar o motivo, destacar pendências e exigir reconciliação da linha. |
| App volta do segundo plano | Reconsultar estado/versão antes de permitir novas escritas. |
| Socket reconecta | Recarregar o snapshot; não presumir que todos os eventos foram recebidos. |
| Sem internet | Preservar caixas e comandos locais; mostrar pendências de envio. |
| Tela diz “online”, mas API não responde | Exibir falha de conexão/sincronização, sem sucesso falso. |
| Finalização feita fora do PWA | Parar edições e reconciliar, sem reenviar comandos antigos. |

`navigator.onLine` apenas ajuda na detecção de rede. Não comprova acesso ao backend ou sucesso no VM. Atualizar em `online`, foco/visibilidade, reconexão e conclusão de uma gravação, além do canal em tempo real. Controlar requisições simultâneas e respostas fora de ordem.

Uma aba suspensa ou PWA fechado não pode prometer socket sempre ativo. Background Sync é recurso complementar e condicionado pelo navegador; o Chrome documenta restrições de instalação, engajamento e frequência. Recuperar ao voltar para o aplicativo continua necessário. [Documentação do Chrome](https://developer.chrome.com/docs/capabilities/periodic-background-sync).

## Proteções operacionais que vale reproduzir

**A.** O APK tem flags de processamento, conjunto de itens em processamento, debounce de leitura, confirmação de finalização, tela que bloqueia navegação durante conclusão e mensagens de sessão expirada. Foram localizados avisos de alteração por outro usuário e validações de estado no servidor VM.

**P.** No Youmart, complementar essas proteções de interface com:

- Autorização no backend por ação, perfil, demanda e aparelho; papel de separador diferente de gestor.
- Código global de caixa e sequência emitidos por transação, sem colisão entre aparelhos.
- Fechamento imutável para o separador; reabertura pelo gestor somente nos estados permitidos, com motivo.
- Quantidade validada pelo servidor, consolidando caixas fechadas e caixa aberta.
- Registro de comando, versão e resposta; nenhuma repetição cega após timeout.
- Validação de estado antes de aplicar um comando offline antigo.
- Confirmação de finalização real no VM antes de marcar integração concluída.

Essas proteções não podem ser copiadas apenas como botões desabilitados. Um cliente modificado ou desatualizado pode ignorar a tela, por isso o servidor precisa preservar as regras.

## O que não transferir como componente

- As classes Flutter do APK não podem ser importadas no projeto React.
- WorkManager, Pairip/assinatura Android e implementação BLE nativa não são proteções web reutilizáveis.
- Branding/placeholder do VM não identifica nosso aplicativo; usar recursos Youmart.
- Atualização por evento não fornece auditoria, exclusividade ou operação offline automaticamente.

## Próxima entrega sugerida

Primeiro reproduzir localmente o acabamento visual: fotos, cards compactos, modais, transições e feedbacks, mantendo as caixas. Depois ativação e leituras reais. Na camada compartilhada, implementar banco, posse e eventos da operação; só então ligar gravações/finalização VM com a matriz de testes já documentada. Esses trabalhos ainda não foram executados nesta pesquisa.

Evidências: métodos `AnimatedRoute`, `SuccessScreen`, `LoadingScreenLock`, `CustomNetworkImage`, `BarcodeInputService`, `HardwareBarcodeListener`, `SocketProcessor` e `SeparationViewModel` no [índice estático](evidencias/metodos-analisados.json). O índice é um inventário de código recuperado, não prova de execução de cada efeito no S24.
