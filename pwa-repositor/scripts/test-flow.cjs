const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 412, height: 915 },
      isMobile: true,
      hasTouch: true,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:5185/?demo=1");
    await page.locator(".pick-card").first().waitFor();
    await page.waitForFunction(()=>document.querySelectorAll(".pick-card").length===3);
    assert.equal(await page.locator(".pick-card").count(), 3);
    await page
      .locator(".pick-card")
      .filter({ hasText: "Youmart CD" })
      .getByRole("button", { name: "Separar", exact: true })
      .click();
    assert.equal(await page.getByRole("button", { name: "Finalizar separação", exact: true }).count(),0);
    await page.getByRole("button", { name: "Criar caixa", exact: true }).click();
    await page
      .locator(".product")
      .filter({ hasText: "Pipoca Mitoka Doce" })
      .getByRole("button", { name: "Separar", exact: true })
      .click();
    await page.getByRole("spinbutton", { name: "Quantidade nesta caixa", exact: true }).fill("3");
    await page.getByRole("button", { name: "Salvar na caixa" }).click();
    await page
      .locator(".product")
      .filter({ hasText: "Pipoca Mitoka Salgada" })
      .getByRole("button", { name: "Separar", exact: true })
      .click();
    await page.getByRole("spinbutton", { name: "Quantidade nesta caixa", exact: true }).fill("2");
    await page.getByRole("button", { name: "Registrar falta", exact: true }).click();
    assert.equal(
      await page
        .getByRole("dialog")
        .getByText(/não serão enviad/)
        .count(),
      0,
    );
    await page.getByRole("button", { name: "Confirmar falta", exact: true }).click();
    await page.getByRole("button", { name: "Fechar caixa", exact: true }).click();
    await page.getByRole("button", { name: "Fechar e gerar etiqueta" }).click();
    await page.locator(".label-qr").waitFor();
    assert.match(await page.locator(".label-code").innerText(), /^YCD-\d{6}$/);
    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await page.getByRole("button", { name: "Finalizar separação", exact: true }).click();
    await page.getByRole("dialog").getByText("Diferenças registradas").waitFor();
    await page.getByRole("button", { name: "Finalizar", exact: true }).click();
    await page.getByRole("button", { name: "Separado · ver relatório" }).click();
    await page.getByText("Separado: 2", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Editar quantidade" }).count(), 0);
    await page.reload();
    await page.locator(".pick-card").first().waitFor();
    await page.getByRole("button", { name: "Separados", exact: false }).last().click();
    await page.getByRole("button", { name: "Separado · ver relatório" }).click();
    await page.getByText("Separado: 2", { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForTimeout(800);
    await page.context().setOffline(true);
    await page.reload();
    await page.locator(".pick-card").first().waitFor();
    await page.getByText("Offline", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "A separar → 3/2 → falta → finalizar → relatório bloqueado → F5 → offline: aprovado.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
