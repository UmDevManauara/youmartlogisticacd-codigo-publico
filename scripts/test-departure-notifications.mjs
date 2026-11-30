import { build } from "esbuild";
import { createServer } from "node:http";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const bundle = await build({
  stdin: {
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{DepartureNotifications}from'./src/features/routes/departure-notifications';function App(){const[screen,setScreen]=useState('Estoque'),[count,setCount]=useState(0),[signal,setSignal]=useState(0);return <><button onClick={()=>setScreen('Histórico')}>Histórico</button><button onClick={()=>setSignal(x=>x+1)}>Notificações {count}</button><main>{screen}</main><DepartureNotifications openSignal={signal} onCount={setCount}/></>;}createRoot(document.getElementById('root')).render(<App/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  alias: { "@": resolve("src") },
  plugins: [
    {
      name: "fixture",
      setup(b) {
        b.onResolve(
          { filter: /departure-notifications\.functions|local-routes\.functions/ },
          (a) => ({ path: a.path, namespace: "fixture" }),
        );
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: `export async function listarSolicitacoesSaida(){const rows=structuredClone(window.requests);if(window.deferPoll){window.deferPoll=false;await new Promise(r=>window.releasePoll=r);}return rows;}export async function decidirSaidaRotaLocal({data}){window.decisions.push(data);if(window.holdDecision)await new Promise(r=>window.releaseDecision=r);window.requests=window.requests.filter(r=>r.id!==data.requestId);return {ok:true};}`,
        }));
      },
    },
  ],
});
const server = createServer((req, res) => {
  res.setHeader("Content-Type", req.url === "/app.js" ? "text/javascript" : "text/html");
  res.end(
    req.url === "/app.js"
      ? bundle.outputFiles[0].contents
      : '<div id="root"></div><script src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.requests = [];
    window.decisions = [];
    window.fixture = {
      id: "r1",
      sessionId: "route",
      route: "Rota teste",
      date: "2026-11-09",
      driver: "Motorista teste",
      requestedAt: "2026-11-09T12:00:00Z",
      notifiedAt: "2026-11-09T12:00:00Z",
      attempts: 1,
      reason: "Uma loja sem caixas",
      manifest: [
        { id: "store", loja: "Loja faltante", pronta: false, previstas: [], coletadas: [] },
      ],
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("button", { name: "Histórico", exact: true }).click();
  await page.evaluate(() => {
    window.requests = [structuredClone(window.fixture)];
    window.dispatchEvent(new Event("focus"));
  });
  await page.getByRole("heading", { name: "Motorista solicita liberação de saída" }).waitFor();
  assert.equal(await page.locator("main").innerText(), "Histórico");
  await page.getByRole("button", { name: "Depois", exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(150);
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.evaluate(() => {
    window.requests[0].notifiedAt = "2026-11-09T12:01:00Z";
    window.requests[0].attempts = 2;
    window.dispatchEvent(new Event("focus"));
  });
  await page.getByRole("dialog").waitFor();
  assert.equal(await page.getByRole("textbox").count(), 0);
  await page.evaluate(() => {
    window.holdDecision = true;
    window.deferPoll = true;
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForFunction(() => !!window.releasePoll);
  await page.getByRole("button", { name: "Negar liberação" }).click();
  await page.getByRole("button", { name: "Salvando decisão…" }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 1);
  await page.evaluate(() => window.releaseDecision());
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.evaluate(() => window.releasePoll());
  await page.waitForTimeout(150);
  assert.equal(
    await page.getByRole("dialog").count(),
    0,
    "late poll cannot resurrect decided requests",
  );
  await page.evaluate(() => {
    window.holdDecision = false;
    window.requests = [{ ...structuredClone(window.fixture), id: "r2" }];
    window.dispatchEvent(new Event("focus"));
  });
  await page.getByRole("dialog").waitFor();
  assert.equal(await page.getByRole("textbox").count(), 0);
  await page.getByRole("button", { name: "Permitir liberação" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(await page.evaluate(() => window.decisions.map((d) => d.approve)), [
    false,
    true,
  ]);
  await page.evaluate(() => {
    window.requests = [{ ...structuredClone(window.fixture), id: "r3" }];
    window.dispatchEvent(new Event("focus"));
  });
  await page.getByRole("dialog").waitFor();
  await page.evaluate(() => {
    window.requests = [];
    window.dispatchEvent(new Event("focus"));
  });
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  console.log(
    "OK: global notification on another sidebar tab, resend opens again, denial/new request/approval, blocking save, stale-response protection and automatic disappearance after complete boarding.",
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
