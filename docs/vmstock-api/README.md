# VMstock: levantamento do APK e da API

Análise em **19/10/2026**, do aplicativo Android **VMstock 1.3.2 (build 33)**, pacote `br.com.vertitecnologia.vmpay.stock`, copiado do S24 autorizado pelo usuário. Este diretório é a referência técnica local para a futura integração do Youmart Logística.

## Resultado principal

O aplicativo usa uma API de dispositivo, em `/api/v1/vmstock_app`, diferente da API pública de integração. Conseguimos autenticar, consultar, iniciar, registrar 2 unidades e finalizar uma separação real no Youmart CD. A API pública passou a mostrar `separate_status=separated`, mantendo `pending=true`: separar e abastecer são etapas distintas.

O APK também contém um módulo de Visitas, com namespace e token próprios. Ele inclui contagem, fotos, checklist, abastecimento e comunicação Bluetooth com VMBox. Essas operações não foram executadas neste levantamento.

O campo de identificação ausente no teste foi localizado: **`name` no login/ativação**. O transporte completo desse campo foi inferido do repositório recuperado; o envio com nome e sua exibição no VMpay ainda precisam de teste específico. Não é necessário inventar um campo `device_name`.

## Como ler as evidências

| Marca | Significado |
|---|---|
| **T — testado** | Requisição real autorizada e resposta conferida no VM, nos testes anteriores a este levantamento. |
| **A — APK** | Construção de caminho, método, chave ou fluxo encontrado no código compilado. Não garante que o servidor aceite todos os cenários. |
| **H — hipótese** | Interpretação que ainda depende de captura, teste ou esclarecimento do VM. |
| **P — proposta Youmart** | Arquitetura recomendada para nosso sistema; não é funcionalidade já implementada. |

Pseudocódigo decompilado **não é o código-fonte original**. Há branches impossíveis, nomes de campos substituídos por offsets e argumentos mal reconstruídos. Strings, chamadas identificadas e endereços são evidências úteis; um `if` ou tipo emitido pelo decompilador não basta para afirmar uma regra operacional. Os testes reais prevalecem quando houver divergência.

## Documentos

1. [Ativação, identificação e sessão](01-ativacao-e-sessao.md).
2. [Contrato da API de separação](02-api-separacao.md).
3. [Modelos, estados, filtros e erros](03-modelos-estados-erros.md).
4. [Tempo real, concorrência e offline](04-tempo-real-offline-concorrencia.md).
5. [Módulo de Visitas e recursos do aparelho](05-modulo-visitas.md).
6. [Integração Youmart, lacunas e próximos testes](06-integracao-youmart-validacao.md).
7. [Visual, fotos, animações, proteções e tempo real no Youmart](07-visual-protecoes-e-tempo-real-youmart.md).
8. [Catálogo de endpoints em JSON](catalogo-endpoints.json), [inventário do APK](inventario-apk.json), [índice dos métodos analisados](evidencias/metodos-analisados.json) e [trechos recuperados dos contratos](evidencias/contratos-recuperados.txt).

## Alcance e reprodução

Foi feito o inventário de **125 bibliotecas próprias**, com **1.641 nomes de funções** recuperados. Foram indexados **1017 métodos de pseudocódigo** em extrações direcionadas a repositórios, modelos, ativação, sessão, separação, sockets, visitas, fotos, BLE e sincronização. Esses números não representam cobertura de execução nem uma auditoria de cada linha do aplicativo. Telas puramente visuais, bibliotecas de terceiros e código Java/nativo não tiveram todos os corpos inspecionados.

Ferramenta principal: [AOTopsy v1.6.0](https://github.com/BroNils/aotopsy). A tentativa com DAE v0.1.13 não conseguiu interpretar o snapshot e não foi usada como evidência de contrato. O scanner identifica o perfil Dart como 3.12.2; a string do engine indica 3.12.0. Tratar como **Dart 3.12.x**, preservando o hash do snapshot e os SHA-256 dos binários para identificar exatamente o artefato.

As extrações volumosas permanecem na área temporária local `youmart-vmstock-analysis`. O projeto contém o inventário, contratos, evidências selecionadas e o script [audit-vmstock-apk.py](../../scripts/audit-vmstock-apk.py). O script só lê arquivos, não acessa rede nem executa o APK. Sua ajuda explica os caminhos de entrada:

```powershell
python scripts/audit-vmstock-apk.py --help
```

Exemplo de extração direcionada, com a ferramenta já obtida:

```text
aotopsy doctor libapp.so
aotopsy export-dart --lib libapp.so --out recovered-repositories --app-only --filter Repository --max 160
aotopsy _debug decompile-native --lib libapp.so --func 0x80eefc
```

Os endereços valem apenas para este build. Atualizar o APK exige refazer a extração; não usar endereços como identificadores de negócio.

## Estado dos testes e dos arquivos

O levantamento atual foi estático: **não criou demandas, não reativou aparelhos e não enviou novas alterações ao VM**. Os resultados ao vivo citados vêm dos testes autorizados anteriores, cujos arquivos são relacionados nos capítulos.

As demandas de teste `5990530`, `6002250` e `6002293` estão canceladas. O último cancelamento liberou as 2 unidades reservadas: o produto 1993984/CD 2313 voltou a total 2.804 e reserva 564, sem ajuste manual nem abastecimento. Ver [auditoria do desfazimento](../desfazimento-testes-vm-2026-10-19.json).

**Não há token, QR de ativação real, APK ou resposta privada de login neste diretório.** A integração de escrita ainda não foi conectada ao PWA nem publicada. Estes contratos foram observados no app; não constituem documentação pública oficial nem garantia de suporte/estabilidade do fornecedor.
