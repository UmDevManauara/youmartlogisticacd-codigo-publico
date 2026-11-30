# Ativação, identificação e sessão

## O que o QR contém

**T/A.** O código copiado do VMpay é Base64 de uma URL de ativação. Depois de decodificado, aponta para o login do módulo e contém um parâmetro `access_token`. Base64 é codificação, não proteção criptográfica. O QR deve receber o mesmo tratamento de uma credencial.

Formato ilustrativo, sem valor real:

```text
https://vmpay.vertitecnologia.com.br/api/v1/vmstock_app/login?access_token=<CREDENCIAL_DE_ATIVACAO>
```

`QRCodeService.getDecodedString`, `PhoneActivationViewModel.accessCodeLogin` e `onQRCodeRead` ligam a entrada manual e o scanner ao fluxo de ativação. O código identifica URLs de `/vmstock_app/` e `/visitor_app/`. Há validação de leitura, URL e presença de `access_token`, com mensagens de QR inválido.

**P.** Nosso backend deve aceitar apenas HTTPS, host autorizado e caminho de ativação esperado. Não reproduzir uma validação genérica por substring e não fazer requisições a qualquer URL escaneada. Decodificar Base64 com/sem padding e validar a URL antes da rede.

## Login e campo de identificação

**T.** `GET` no login retornou 404; `POST` no endereço de ativação, sem campos adicionais, retornou 200 com:

```json
{"operator":{"id":123,"name":"Exemplo"}}
```

Esse ID e nome são ilustrativos. A resposta do teste continha apenas `operator`; **não foi recebido um token novo nessa resposta**. O token vindo do QR foi aceito nas consultas e escritas posteriores. Não é correto supor um fluxo OAuth com refresh token.

**A.** `CommonRepository.login`, endereço nativo `0x8005ac` (sufixo simbólico `389b2c`), recupera `access_token` da URL, constrói um mapa com **`access_token` e `name`**, adiciona `Authorization` contendo o token e faz POST em:

- `/api/v1/vmstock_app/login/`, para Separação;
- `/api/v1/visitor_app/login/`, para Visitas.

O mapa de `access_token`/`name` é passado à chamada Dio. A leitura dos argumentos indica parâmetros de consulta; essa colocação e a aceitação de alternativas no corpo ainda não foram verificadas com nome preenchido. No teste já bem-sucedido, o token estava na query. No APK, o cabeçalho `Authorization` recebe o valor do token; não há evidência nessa função de prefixo `Bearer`.

**A/H.** `Session.restoreIfNeeded` monta uma identificação a partir de dois atributos de `AndroidDeviceInfo`, separados por espaço. A correspondência exata dos offsets com fabricante/modelo/dispositivo não foi reconstituída. `PhoneActivationViewModel` passa o valor de sessão à função de login.

O teste anterior omitiu `name`, e a interface do VMpay mostrou identificação vazia/“Smartphone null”. O campo encontrado é compatível com essa ausência, mas **a correção visual ainda não foi testada**. A ativação com nome não foi repetida durante esta pesquisa para não modificar o cadastro já utilizado.

**P.** Nome sugerido no Youmart: `Youmart CD · S24 · 01`, editável no cadastro do aparelho. Não usar esse nome como identidade de funcionário: aparelho pode ser compartilhado. O usuário do Youmart identifica quem criou/fechou cada caixa.

## Persistência e modos

**A.** O app guarda em `SharedPreferences`:

| Chave | Papel observado |
|---|---|
| `stock_access_token` | Credencial do modo Separação. |
| `visitor_access_token` | Credencial do modo Visitas. |
| `operator` | Nome do operador retornado pelo VM. |
| `activation_origin` | Origem associada à ativação; alimenta atualização de configuração. |
| `activated` | Indicador local usado na ativação/desativação. |

`Session.restoreIfNeeded` restaura os valores em memória. `BootstrapViewModel.checkActivation` decide entre ativação, seleção de modo, picklists e agendas. O app admite modos ativados independentemente. `ModeConfigViewModel.deactivateMode` remove a credencial do modo correspondente; a tela avisa que será necessária nova ativação pela plataforma.

**A.** O diálogo de sessão expirada remove tokens, operador, `activated` e `activation_origin`, limpa a sessão e navega para ativação. Há tratamento específico de falha de carregamento de picklists para sessão expirada; não foi comprovado que todo 401, de qualquer endpoint, percorra o mesmo caminho.

**Não determinado:** duração do token, expiração por inatividade, reutilização do mesmo QR, limitação a um hardware, renovação, revogação instantânea e quantidade de dispositivos permitidos. O acesso pelo nosso cliente Python mostra que os endpoints testados não exigiram um identificador de hardware adicional; isso não comprova liberdade de compartilhamento de uma ativação entre aparelhos.

## Cabeçalhos e identificação técnica

**A.** `getOptionsHeaders` (`0x765d3c`) constrói as chaves:

- `AppVersion`;
- `SOVersion`, com montagem de texto `Android … (SDK …)`;
- `Device`, com dois atributos do aparelho.

O interceptor `PackageNameInterceptor` acrescenta `X-Package-Name`. Não foi comprovado que o servidor exija esses cabeçalhos: nossos testes funcionaram com cabeçalhos HTTP básicos. Eles são metadados técnicos, diferentes do **`name` de ativação** e do usuário Youmart.

**P.** Se enviarmos metadados no futuro, usar versão e identificação verdadeiras do cliente Youmart, sem alegar que ele é o aplicativo oficial. Validar separadamente qual campo aparece na lista de smartphones e em “Separado por”.

## Destino recomendado da credencial

**P.** O PWA faz login Youmart e envia o código escaneado ao backend autenticado. O backend valida a URL, ativa o aparelho e guarda a credencial protegida, associada a um ID de instalação do PWA. O navegador recebe o estado da conexão, não o token VM nas respostas comuns. Remover o código da memória da tela após uso; não registrá-lo em logs/analytics nem versioná-lo.

Reativar não deve apagar caixas locais pendentes. Revogar no Youmart deve impedir novas operações imediatamente no nosso backend, mesmo se a revogação correspondente no VM ainda for manual. Apagar dados do navegador pode apagar a identidade local do PWA e exigir reconexão.

Evidência de teste: [ativação validada](../teste-ativacao-vmstock-2026-10-19.json). Evidência estática: índice `CommonRepository.login`, `PhoneActivationViewModel`, `Session`, `BootstrapViewModel`, `QRCodeService` em [métodos analisados](evidencias/metodos-analisados.json).
