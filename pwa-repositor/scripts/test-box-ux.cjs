const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const p = await b.newPage({
      viewport: { width: 412, height: 915 },
      isMobile: true,
      hasTouch: true,
    });
    await p.goto("http://127.0.0.1:5185/?demo=1");
    await p
      .locator(".pick-card")
      .filter({ hasText: "Youmart CD" })
      .getByRole("button", { name: "Separar", exact: true })
      .click();
    await p.getByRole("button", { name: "Criar caixa", exact: true }).click();
    const sweet = () => p.locator(".product").filter({ hasText: "Pipoca Mitoka Doce" });
    await sweet().getByRole("button", { name: "Separar", exact: true }).click();
    await p.getByRole("spinbutton", { name: "Quantidade nesta caixa", exact: true }).fill("1");
    await p.getByRole("button", { name: "Salvar na caixa", exact: true }).click();
    await sweet().getByText("Restam 2", { exact: true }).waitFor();
    await p.getByRole("button", { name: "Fechar caixa", exact: true }).click();
    await p.getByText("Ainda faltam 2 produtos nesta separação.", { exact: true }).waitFor();
    await p.getByRole("button", { name: "Fechar e gerar etiqueta" }).click();
    await p.locator(".label-qr").waitFor();
    await p.getByRole("button", { name: "Voltar às caixas", exact:true }).click();
    await p.getByRole("button", {name:"Ver etiqueta da caixa 1",exact:true}).waitFor();
    assert.equal(await p.locator('.product').count(),0);
    await p.getByRole("button", {name:"Criar caixa",exact:true}).click();
    await p.getByRole("button", {name:"Voltar às caixas",exact:true}).click();
    assert.equal(await p.getByRole("button", {name:"Ver etiqueta da caixa 2",exact:true}).isDisabled(),true);
    assert.equal(await p.getByRole("button", {name:"Criar caixa",exact:true}).count(),0);
    await p.getByRole("button", {name:"Continuar caixa 2",exact:true}).click();
    await p.getByRole("button", { name: "Configurações do teste" }).click();
    await p.getByRole("checkbox", { name: /Leitura contínua/ }).check();
    await p.getByRole("button", { name: "Fechar", exact: true }).click();
    await p.getByRole("button", { name: "Ler código de barras", exact: true }).click();
    await p.getByRole("button", { name: "Digitar código manualmente" }).click();
    await p.getByRole("textbox", { name: "Código de barras do produto" }).fill("7897412400039");
    await p.getByRole("button", { name: "Localizar produto" }).click();
    assert.equal(
      await p.getByRole("spinbutton", { name: "Quantidade nesta caixa", exact: true }).inputValue(),
      "2",
    );
    await p.locator(".quantity-context").getByText("1 un.", { exact: true }).waitFor();
    await p.getByRole("button", { name: "Salvar na caixa", exact: true }).click();
    await p.getByRole("dialog", { name: "Escanear código de barras" }).waitFor();
    await p.getByRole("button", { name: "Voltar do leitor" }).click();
    await p.reload();
    await p.getByRole("button", { name: "Em Separação", exact: false }).click();
    await p
      .locator(".pick-card")
      .filter({ hasText: "Youmart CD" })
      .getByRole("button", { name: "Continuar", exact: false })
      .click();
    await p.getByRole("button", {name:"Continuar caixa 2",exact:true}).click();
    await p.getByRole("button", { name: "Separados", exact: false }).click();
    await sweet().getByText("Separado: 3", { exact: true }).waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    console.log("Parcial → segunda caixa → caixas recolhidas → leitura contínua → F5: aprovado.");
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
