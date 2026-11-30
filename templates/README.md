# Etiquetas de caixas

Modelo aprovado: **100 × 50 mm, 203 dpi (800 × 400 pontos)**.

- Logo Youmart monocromática pequena no canto superior esquerdo.
- Nome do local em destaque e código real da caixa abaixo.
- QR Code grande à direita, com margem de leitura livre.
- Contorno fino aberto ao redor da logo.

`shared/box-label.ts` é a fonte usada pela API de impressão, PWA, prévias do site e emissor Electron. O QR mantém apenas o identificador original da caixa. O arquivo ZPL contém uma cópia e usa pixels monocromáticos para preservar acentos, fontes e proporções sem depender das fontes da impressora.

Os ativos estáticos da logo, contorno e fonte ficam em `shared/box-label-assets.json`. Para recompilá-los a partir da referência visual aprovada: `node scripts/build-label-assets.mjs`. Para atualizar o módulo empacotado no Electron: `node scripts/build-emissor-label.mjs` (também executado antes de gerar o instalador).

Prévia e arquivo de impressão sem enviar à impressora:

```powershell
node scripts/render-box-label.mjs "Reserva das Praias" "MODELO-000001" ".local/etiqueta-caixa"
```

Pedidos já enfileirados e registros antigos conservam seu conteúdo e tamanho originais. O modelo vale para as novas solicitações de impressão e reimpressão. O emissor antigo já envia o novo ZPL recebido do servidor; instalar a versão 1.1.0 atualiza também sua prévia e o tamanho registrado no histórico. A versão pública do servidor só muda após publicação autorizada.
