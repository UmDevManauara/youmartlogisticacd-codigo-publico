import { renderExceptions, reportException } from "./exceptions.js";

document.addEventListener("click", (event) => {
  document.querySelectorAll(".driver-options[open]").forEach((menu) => {
    if (!menu.contains(event.target)) menu.open = false;
  });
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  document.querySelectorAll(".driver-options[open]").forEach((menu) => {
    menu.open = false;
    menu.querySelector("summary").focus();
  });
});
const app = document.querySelector("#app"),
  scanner = document.querySelector("#scanner"),
  notice = document.querySelector("#notice");
let state = { userId: null, snapshot: null, queue: [] },
  db,
  busy = false,
  acting = false,
  bootReady = false,
  testEntryError = "",
  stream,
  scanTask,
  scanContext,
  scanBusy = false,
  refreshing = false,
  interactionVersion = 0,
  online = navigator.onLine;
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Manaus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
let date = today();
let selectedStop = null;
let routeChosen = false,
  choosingRoute = false,
  routesLoading = false,
  routesError = "";
const workflow = document.querySelector("#workflow");
function sheet(title, body, submit = "Confirmar") {
  workflow.innerHTML = `<form><div class="scanner-heading"><h2 id="workflow-title">${esc(title)}</h2><button type="button" class="secondary sheet-close" aria-label="Fechar">×</button></div>${body}<p class="form-error" role="alert"></p><div class="sheet-actions"><button type="button" class="secondary sheet-cancel">Voltar</button><button type="submit">${esc(submit)}</button></div></form>`;
  return new Promise((resolve) => {
    let answer = null;
    workflow.onclose = () => resolve(answer);
    workflow.querySelector(".sheet-close").onclick = () => workflow.close();
    workflow.querySelector(".sheet-cancel").onclick = () => workflow.close();
    workflow.querySelector("form").onsubmit = (event) => {
      event.preventDefault();
      answer = new FormData(event.target);
      workflow.close();
    };
    workflow.showModal();
    workflow.querySelector(".sheet-close").focus();
  });
}
function routeManifest(s) {
  return (
    s.departure?.manifest ||
    s.stops.map((st) => {
      const ds = s.deliveries.filter((d) => d.stopId === st.id);
      return {
        loja: st.name,
        previstas: ds.flatMap((d) => d.codes),
        coletadas: ds.flatMap((d) => d.load?.coletadas || []),
        pronta: !!ds.length && ds.every((d) => !d.blocked),
      };
    })
  );
}
function manifestSummary(s) {
  return `<div class="manifest-summary">${routeManifest(s)
    .map(
      (m) =>
        `<p><strong>${esc(m.loja)}</strong><br>${m.coletadas.length}/${m.previstas.length} caixas${!m.pronta || !m.previstas.length ? " · Separação pendente" : ""}</p>`,
    )
    .join("")}</div>`;
}
function scanFeedback(message) {
  document.querySelector("#retry-store-scan").hidden = true;
  document.querySelector("#scan-hint").classList.remove("wrong-store-warning");
  const target = scanner.open
    ? document.querySelector("#scan-hint")
    : document.querySelector("#scan-feedback");
  target.textContent = message;
  target.hidden = !message;
}
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const uid = () => crypto.randomUUID();
function info(title, message, danger = false) {
  document.querySelector("#notice-content").innerHTML =
    `<h2 class="${danger ? "alert-title" : ""}">${esc(title)}</h2><p>${esc(message)}</p>`;
  if (!notice.open) notice.showModal();
  if (danger) {
    navigator.vibrate?.([250, 100, 250]);
    try {
      const c = new AudioContext(),
        o = c.createOscillator(),
        g = c.createGain();
      o.connect(g);
      g.connect(c.destination);
      g.gain.value = 0.12;
      o.frequency.value = 230;
      o.start();
      o.stop(c.currentTime + 0.35);
      o.onended = () => c.close();
    } catch {}
  }
}
let resumeScanAfterNotice = null;
document.querySelector("#close-notice").onclick = () => notice.close();
notice.addEventListener("close", () => {
  const resume = resumeScanAfterNotice;
  resumeScanAfterNotice = null;
  if (resume) void resume();
});
function unloadWarning(message, title = "Esta caixa não pertence a esta loja") {
  const context = scanContext;
  releaseCamera();
  info(title, message, true);
  resumeScanAfterNotice = async () => {
    if (!scanner.open || scanContext !== context) return;
    lastDetected = "";
    setScanMode(false);
    document.querySelector("#close-scan").focus();
    await startCamera();
  };
}
function wrongRouteWarning(message, title = "Caixa em rota errada") {
  unloadWarning(message, title);
  const guidance = document.createElement("section");
  guidance.className = "wrong-route-guidance";
  guidance.innerHTML = `<svg class="route-guidance-picture" viewBox="0 0 260 110" role="img" aria-label="Caixa mantida no caminhão e contato com a equipe Youmart"><g fill="none" stroke="#20574b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path fill="#e0f3e9" d="M18 30h103v51H18z"/><path fill="#bde5d5" d="M121 47h23l19 22v12h-42z"/><path d="M132 53h10l12 15h-22z"/><circle fill="#fff" cx="43" cy="83" r="11"/><circle fill="#fff" cx="139" cy="83" r="11"/><path fill="#f8dcad" stroke="#9a681e" d="M48 45h43v31H48z"/><path stroke="#9a681e" d="M69 45v13m-13 8h12"/></g><g class="route-guidance-phone" fill="none" stroke="#087c6b" stroke-width="4" stroke-linecap="round"><rect fill="#e0f3e9" x="197" y="22" width="37" height="67" rx="8"/><path d="M209 31h13m-10 48h7"/><path class="route-guidance-wave" d="M243 40q9 15 0 30M187 40q-9 15 0 30"/></g></svg><ol><li><strong>Mantenha a caixa no caminhão.</strong> Não desembarque neste local.</li><li>Entre em contato com a <strong>equipe Youmart</strong> e peça instruções sobre o que fazer com a caixa.</li></ol>`;
  document.querySelector("#notice-content").append(guidance);
}
function unloadingProgress(s, stopId) {
  const deliveries = s.deliveries.filter((d) => d.stopId === stopId);
  return {
    count: deliveries.reduce((sum, d) => sum + (d.load?.entregues.length || 0), 0),
    total: deliveries.reduce((sum, d) => sum + (d.load?.coletadas.length || 0), 0),
  };
}
function updateScanProgress(count, total) {
  document.querySelector("#scan-progress-count").textContent = `Caixas: ${count} de ${total}`;
  document.querySelector("#scan-progress").hidden = false;
}
async function animateScanSuccess(count, total) {
  const context = scanContext;
  const icon = document.querySelector("#scan-success");
  const badge = document.querySelector(".scan-progress-check");
  if (
    !scanner.open ||
    document.querySelector("#camera-reader").hidden ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    updateScanProgress(count, total);
    return;
  }
  icon.hidden = false;
  const from = icon.getBoundingClientRect(),
    to = badge.getBoundingClientRect();
  const dx = to.x + to.width / 2 - from.x - from.width / 2;
  const dy = to.y + to.height / 2 - from.y - from.height / 2;
  const animation = icon.animate(
    [
      { transform: "scale(.65)", opacity: 0 },
      { transform: "scale(1)", opacity: 1, offset: 0.2 },
      { transform: "scale(1)", opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(${to.width / from.width})`, opacity: 1 },
    ],
    { duration: 720, easing: "cubic-bezier(.2,.7,.2,1)", fill: "forwards" },
  );
  await animation.finished.catch(() => {});
  if (scanContext === context) icon.hidden = true;
  animation.cancel();
  if (scanner.open && scanContext === context) updateScanProgress(count, total);
}
async function openDb() {
  db = await new Promise((resolve, reject) => {
    const r = indexedDB.open("youmart-motorista", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("state");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const saved = await new Promise((resolve, reject) => {
    const r = db.transaction("state").objectStore("state").get("session");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  if (saved) state = saved;
  state.selectedRouteId ||= state.snapshot?.testSessionId;
  date = today();
}
async function persist() {
  await new Promise((resolve, reject) => {
    const tx = db.transaction("state", "readwrite");
    tx.objectStore("state").put(state, "session");
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
async function api(path, body) {
  const routeId = body?.routeSessionId || state.selectedRouteId;
  const r = await fetch("/api/motorista/" + path, {
    signal: AbortSignal.timeout(25000),
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...(body ? { "Content-Type": "application/json", "x-ym-driver": "1" } : {}),
      ...(routeId ? { "x-ym-route": routeId } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || "Falha ao conectar.");
    e.status = r.status;
    throw e;
  }
  return data;
}
function view() {
  if (!state.snapshot) return null;
  const s = structuredClone(state.snapshot);
  for (const e of state.queue) {
    if (["incident", "transfer-receipt"].includes(e.action)) continue;
    const d = s.deliveries.find((d) => d.id === e.operationId);
    if (!d) continue;
    d.load ||= {
      operacao_id: d.id,
      previstas: d.codes,
      coletadas: [],
      entregues: [],
      saiu_em: null,
      chegou_em: null,
      entregue_em: null,
    };
    const l = d.load;
    if (e.action === "load" && !l.coletadas.includes(e.code)) {
      l.coletadas.push(e.code);
      d.stage = "coletado";
    }
    // Saídas antigas na fila só liberam as entregas após confirmação do servidor.
    if (e.action === "arrival") l.chegou_em ||= e.occurredAt;
    if (e.action === "unload" && !l.entregues.includes(e.code)) l.entregues.push(e.code);
    if (e.action === "deliver" && l.entregues.length === d.codes.length) {
      l.entregue_em = e.occurredAt;
      d.stage = "entregue";
    }
  }
  if (s.deliveries.some((d) => d.load?.saiu_em)) {
    s.deliveries = s.deliveries.filter((d) => d.load?.saiu_em && d.load.coletadas.length);
    for (const d of s.deliveries) d.codes = [...d.load.coletadas];
    s.stops = s.stops.filter((st) => s.deliveries.some((d) => d.stopId === st.id));
  }
  return s;
}
function applyRoutePhase(s) {
  const departed =
    s.deliveries.some((d) => d.load?.saiu_em) || s.exceptions?.summary?.trajeto_iniciado;
  const collection = app.querySelector(".wrap > section.card");
  if (!departed && app.querySelector("header small"))
    app.querySelector("header small").textContent = `${s.driver.plate} · Preparação da carga no CD`;
  const heading = collection?.nextElementSibling;
  const cards = [...app.querySelectorAll(".wrap > section.card")].slice(1);
  const stepper = document.createElement("nav");
  stepper.className = "route-steps";
  stepper.setAttribute("aria-label", "Etapas da rota");
  stepper.innerHTML = `<span class="${!departed ? "active" : "done"}">① Coletar caixas</span><span class="${departed ? "active" : ""}">② Entregar nas lojas</span>`;
  collection?.before(stepper);
  if (s.routeOnly) {
    const banner = [...app.children].find(
      (el) => el.classList.contains("banner") && el.textContent.includes("ROTA LOCAL"),
    );
    banner?.remove();
  }
  if (departed) {
    if (collection) collection.hidden = true;
    if (heading) heading.textContent = "Suas entregas";
    s.stops.forEach((stop, i) => {
      if (cards[i])
        cards[i].hidden = !s.deliveries.some(
          (d) => d.stopId === stop.id && d.load?.saiu_em && d.load.coletadas.length,
        );
    });
    // Uma caixa apenas prevista não aparece como volume transportado.
    for (const detail of app.querySelectorAll("details")) {
      if (!detail.closest(".pin")) continue;
      for (const li of detail.querySelectorAll("li")) {
        if (!/coletada|entregue/.test(li.textContent)) li.remove();
      }
    }
    return;
  }
  if (heading) heading.hidden = true;
  cards.forEach((card) => {
    card.hidden = true;
  });
  // O estado confirmado pelo servidor inclui também operações ainda em separação.
  const e = s.departure;
  const missing =
    e?.missing ??
    s.deliveries.reduce((n, d) => n + d.codes.length - (d.load?.coletadas.length || 0), 0);
  const loaded = s.deliveries.reduce((n, d) => n + (d.load?.coletadas.length || 0), 0);
  const complete = e ? e.complete : missing === 0 && loaded > 0;
  const approved = e?.request?.status === "aprovado";
  const departButton = app.querySelector('[data-act="depart"]');
  if (departButton) {
    departButton.disabled =
      !online || busy || !loaded || (!complete && !approved) || !!state.queue.length;
    departButton.textContent = "Finalizar coleta e iniciar trajeto";
  }
  const list = document.createElement("section");
  list.className = "collection-manifest";
  list.innerHTML = `${!complete && loaded ? `<div class="departure-status"><strong>${approved ? "Saída incompleta aprovada" : e?.request?.status === "pendente" ? "Aguardando aprovação da gestão" : e?.request?.status === "recusado" ? "Saída não autorizada" : e?.request?.status === "cancelado" ? "Pedido de liberação cancelado" : "Coleta incompleta"}</strong>${e?.request?.decisao ? `<p>${esc(e.request.decisao)}</p>` : ""}${!approved ? `<button class="secondary" data-request-departure ${!online || busy || state.queue.length || e?.request?.status === "aprovado" ? "disabled" : ""}>Solicitar liberação de saída</button>` : ""}</div>` : ""}`;
  collection?.after(list);
  list
    .querySelector("[data-request-departure]")
    ?.addEventListener("click", () => act("request-departure"));
}
function render() {
  if (testEntryError) {
    app.innerHTML = `<div class="login"><h1>Teste não iniciado</h1><p>${esc(testEntryError)}</p><p class="muted">Os registros existentes foram preservados. Abra um link de teste válido gerado pela gestão.</p></div>`;
    return;
  }
  if (state.userId && date !== today()) {
    date = today();
    routeChosen = false;
    selectedStop = null;
  }
  if (state.userId && (!routeChosen || state.snapshot?.date !== today())) {
    renderRoutePicker();
    return;
  }
  const s = view();
  if (!state.userId || !s) {
    app.innerHTML = `<div class="login"><img src="icon.svg" alt=""><h1>Youmart Motorista</h1><p class="muted">Entre com seu acesso de motorista.</p><form id="login"><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Senha<input name="password" type="password" autocomplete="current-password" required></label><button ${busy ? "disabled" : ""}>${busy ? "Conectando…" : "Entrar"}</button></form><p class="muted" id="login-error"></p></div>`;
    document.querySelector("#login").onsubmit = login;
    return;
  }
  const ds = s.deliveries,
    expected = ds.reduce((n, d) => n + d.codes.length, 0),
    loaded = ds.reduce((n, d) => n + (d.load?.coletadas.length || 0), 0),
    finished = s.stops.filter(
      (st) =>
        st.status === "concluida" ||
        (ds.filter((d) => d.stopId === st.id).length > 0 &&
          ds.filter((d) => d.stopId === st.id).every((d) => d.load?.entregue_em)),
    ).length;
  app.innerHTML = `<header><div class="row"><strong>YOUMART · MOTORISTA</strong></div><h1>Olá, ${esc(s.driver.name.split(" ")[0])}</h1><small>${esc(s.driver.plate)} · Lojas com entrega: ${finished}/${s.stops.length}</small></header>${!online ? '<div class="banner">Sem conexão. Os registros ficam neste aparelho até sincronizar.</div>' : ""}${state.queue.length ? `<div class="banner ${state.queue.some((e) => e.error) ? "error" : ""}"><strong>Registros aguardando sincronização: ${state.queue.length}.</strong> ${esc(state.queue.find((e) => e.error)?.error || "")}<button class="secondary" data-act="pending">Ver pendências</button></div>` : ""}${s.syncPending ? '<div class="banner">Registros salvos no Logística. Confirmação da rota local pendente; toque em Atualizar para tentar novamente.</div>' : ""}<div class="wrap"><div class="row"><label style="flex:1">Rota do dia<input id="date" type="date" max="${today()}" value="${date}" ${state.queue.length ? "disabled" : ""}></label><button class="secondary" data-act="refresh" ${busy ? "disabled" : ""}>Atualizar</button></div><section class="card"><span class="badge">COLETA NO CD</span><div class="count">${loaded}<span class="muted"> / ${expected} caixas</span></div><progress value="${loaded}" max="${expected || 1}"></progress><div class="stack" style="margin-top:14px"><button data-act="scan-load" ${!expected || busy ? "disabled" : ""}>▣ Registrar caixa</button><button class="secondary" data-act="depart" ${!ds.some((d) => d.load?.coletadas.length && !d.load.saiu_em) || busy ? "disabled" : ""}>Finalizar coleta e iniciar trajeto</button></div></section><h2>Lojas da sua rota</h2>${s.stops
    .map((st, index) => {
      const items = ds.filter((d) => d.stopId === st.id),
        done =
          st.status === "concluida" || (items.length && items.every((d) => d.load?.entregue_em)),
        transit = items.some((d) => d.load?.saiu_em),
        collecting = items.some((d) => d.load?.coletadas.length);
      return `<section class="card ${done ? "delivered" : transit ? "transit" : collecting ? "collecting" : ""}"><span class="badge">${index + 1} · ${done ? "Entregue" : transit ? "Em trânsito" : collecting ? "Coletando" : "Aguardando coleta"}</span><h3 style="margin-top:12px">${esc(st.name)}</h3><p class="muted">${esc(st.address || "Endereço ainda não cadastrado")}</p>${st.latitude !== null && st.longitude !== null ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${Number(st.latitude)},${Number(st.longitude)}" target="_blank" rel="noopener noreferrer">Abrir navegação ↗</a>` : '<p class="muted">Localização pendente de cadastro pela gestão.</p>'}${!items.length ? '<p class="muted">Aguardando caixas prontas e vinculadas a esta loja no dia.</p>' : ""}${items.map((d) => `<div class="pin" style="margin-top:14px"><strong>${d.codes.length} caixas</strong><p class="muted">${d.load?.coletadas.length || 0} coletadas · ${d.load?.entregues.length || 0} descarregadas</p>${d.blocked ? `<p class="offline-label">${esc(d.blocked)}</p>` : ""}${d.load?.pendencia ? `<p class="offline-label">Pendência: ${esc(d.load.pendencia)}</p>` : ""}<details><summary>Códigos das caixas</summary><ul>${d.codes.map((c) => `<li>${esc(c)} ${d.load?.entregues.includes(c) ? "✓ entregue" : d.load?.coletadas.includes(c) ? "✓ coletada" : ""}</li>`).join("")}</ul></details>${d.load?.saiu_em && !d.load.entregue_em && !d.blocked ? `<div class="stack">${!d.load.chegou_em ? `<button data-act="arrival" data-id="${d.id}" ${busy ? "disabled" : ""}>Cheguei à loja</button>` : `<button data-act="scan-unload" data-id="${d.id}" ${busy ? "disabled" : ""}>Desembarcar mercadoria</button><button class="secondary" data-act="deliver" data-id="${d.id}" ${d.load.entregues.length !== d.load.coletadas.length || busy ? "disabled" : ""}>Finalizar entrega</button>${d.load.entregues.length < d.load.coletadas.length ? `<button class="secondary" data-act="partial-delivery" data-id="${d.id}" ${busy ? "disabled" : ""}>Finalizar mesmo assim</button>` : ""}`}</div>` : ""}</div>`).join("")}</section>`;
    })
    .join(
      "",
    )}<footer>Última consulta: ${new Date(s.fetchedAt).toLocaleString("pt-BR")}<br>Os produtos das caixas não são exibidos neste aplicativo.</footer></div>`;
  if (s.testMode)
    app
      .querySelector("header")
      .insertAdjacentHTML(
        "afterend",
        s.routeOnly
          ? '<div class="banner"><strong>ROTA LOCAL · YOUMART CD</strong><br>Separação real no VM. Chegada e entrega não são enviadas ao Geral.</div>'
          : '<div class="banner"><strong>TESTE ISOLADO · YOUMART CD</strong><br>Mesmo fluxo e GPS. As mensagens ficam no simulador local; nada é enviado ao Geral.</div>',
      );
  if (s.routeConflicts)
    app
      .querySelector("header")
      .insertAdjacentHTML(
        "afterend",
        `<div class="banner error">${Number(s.routeConflicts)} carga(s) já coletadas não correspondem mais à rota atual. Solicite revisão à gestão antes de continuar.</div>`,
      );
  document.querySelector("#date").closest("label").remove();
  app
    .querySelectorAll("[data-act]")
    .forEach((el) => (el.onclick = () => act(el.dataset.act, el.dataset.id)));
  applyRoutePhase(s);
  enhanceMobile(s);
  renderExceptions(s, exceptionHooks());
  renderCompactStores(s);
  const options = document.createElement("details");
  options.className = "driver-options";
  options.innerHTML =
    '<summary aria-label="Mais opções da rota">⋮</summary><div class="driver-options-list"></div>';
  const actions = options.querySelector("div");
  const choose = document.createElement("button");
  choose.className = "secondary";
  choose.textContent = "Escolher rota";
  choose.disabled = !!state.queue.length;
  choose.onclick = () => {
    routeChosen = false;
    render();
    void loadRoutes();
  };
  actions.append(choose);
  const departed =
    s.deliveries.some((d) => d.load?.saiu_em) || s.exceptions?.summary?.trajeto_iniciado;
  const routeClosed = !!s.exceptions?.summary?.encerramento;
  app.querySelectorAll("[data-request-departure]").forEach((button) => button.remove());
  if (!departed && !routeClosed) {
    const request = document.createElement("button");
    request.className = "secondary";
    request.dataset.requestDeparture = "";
    request.textContent =
      s.departure?.request?.status === "pendente"
        ? "Reenviar pedido de liberação"
        : "Pedir liberação de rota";
    const loaded = s.deliveries.some((d) => d.load?.coletadas.length);
    request.disabled =
      !online ||
      busy ||
      !!state.queue.length ||
      !loaded ||
      s.departure?.complete ||
      s.departure?.request?.status === "aprovado";
    request.title = !loaded
      ? "Confirme o embarque de pelo menos uma loja antes de solicitar a saída."
      : s.departure?.request?.status === "pendente"
        ? "Aguardando decisão da gestão."
        : "Solicite autorização da gestão para sair com coleta incompleta.";
    request.onclick = () => {
      options.open = false;
      void act("request-departure");
    };
    actions.append(request);
  }
  for (const selector of [
    ...(departed && !routeClosed ? ["[data-route-report]"] : []),
    '[data-act="refresh"]',
  ]) {
    const button = app.querySelector(selector);
    if (button) {
      actions.append(button);
      button.addEventListener("click", () => {
        options.open = false;
      });
    }
  }
  if (departed) {
    const report = actions.querySelector("[data-route-report]");
    if (report)
      report.onclick = () => {
        options.open = false;
        void exceptionHooks().run(() =>
          reportDriverProblem(
            selectedStop ? s.deliveries.find((d) => d.stopId === selectedStop)?.id : null,
          ),
        );
      };
  }
  if (departed && selectedStop)
    options.querySelector("summary").setAttribute("aria-label", "Mais opções da loja");
  app.querySelector("header .row").append(options);
  const chip = document.createElement("span");
  chip.className = "driver-sync-chip";
  chip.textContent = busy
    ? "Sincronizando…"
    : state.queue.some((e) => e.error)
      ? "Precisa revisar"
      : state.queue.length
        ? "Sincronização pendente"
        : !online
          ? "Salvo neste aparelho"
          : s.syncPending
            ? "Confirmação pendente"
            : "Sincronizado";
  chip.hidden = !busy && !state.queue.length && online && !s.syncPending;
  app.querySelector("header .row").insertBefore(chip, options);
  app.querySelector(".wrap > .row")?.remove();
  if (!s.departure?.request) app.querySelector(".simple-collection .departure-status")?.remove();
}
function beverageDescription(b) {
 const per=Math.max(1,b.unitsPerPack||1),packs=Math.floor(b.units/per),rest=b.units%per;
 if(per<=1)return `${b.name} - ${b.units} un.`;
 return `${b.name} · ${packs} fardos${rest?` + ${rest} un.`:""}`;
}
function volumeLabel(d,code) { const b=d.beverages?.find(b=>b.code===code);return b?beverageDescription(b):code; }
function storeVolumeSummary(items) { const physical=items.reduce((n,d)=>n+d.codes.filter(c=>!d.beverages?.some(b=>b.code===c)).length,0),beverages=items.flatMap(d=>d.beverages||[]);return `${physical} caixas${beverages.length?` · ${beverages.reduce((n,b)=>n+Math.floor(b.units/Math.max(1,b.unitsPerPack)),0)} fardos de bebidas`:""}`; }
async function boardBeverages(s) {
 const items=s.deliveries.filter(d=>d.beverages?.length);if(items.some(d=>d.blocked))return info("Bebidas ainda não liberadas","Aguarde o CD concluir os pedidos.");
 const products=new Map();for(const d of items)for(const b of d.beverages){const key=`${b.productId||b.name}:${b.unitsPerPack}`;const old=products.get(key);products.set(key,old?{...old,units:old.units+b.units}:{...b});}
 const answer=await sheet("Conferir bebidas da rota",`<p>Confira o total dos fardos soltos que entrou no caminhão.</p>${[...products.values()].map((b,i)=>`<label><input type="checkbox" required name="beverage" value="${i}">${esc(beverageDescription(b))}</label>`).join("")}`,"Confirmar embarque das bebidas");if(!answer)return;
 busy=true;try{await sync();if(state.queue.length)throw Error("Sincronize os registros pendentes antes do embarque.");await foregroundApi("Confirmando bebidas da rota…","load-beverages",{date:s.date,commandId:uid(),occurredAt:new Date().toISOString(),manifest:items.map(d=>({id:d.id,codes:d.beverages.map(b=>b.code)}))});await refresh();}catch(e){info("Embarque não confirmado",e.message,true);}finally{busy=false;render();}
}
async function unloadBeverages(items) {
 const pending=items.flatMap(d=>(d.beverages||[]).filter(b=>d.load?.coletadas.includes(b.code)&&!d.load.entregues.includes(b.code)).map(b=>({d,b})));
 const answer=await sheet("Desembarcar bebidas",`<p>Marque os fardos que foram deixados nesta loja.</p>${pending.map(({b},i)=>`<label><input type="checkbox" name="beverage" value="${i}">${esc(beverageDescription(b))}</label>`).join("")}`,"Confirmar descarga");if(!answer)return;
 const selected=new Set(answer.getAll("beverage"));if(!selected.size)return;
 for(let i=0;i<pending.length;i++)if(selected.has(String(i))){const event=await enqueue("unload",pending[i].d,{code:pending[i].b.code});await confirmDeliveryEvent(event);}
 await refresh();render();
}
function renderCompactStores(s) {
  const confirmed = state.snapshot,
    departed = s.deliveries.some((d) => d.load?.saiu_em) || s.exceptions?.summary?.trajeto_iniciado,
    closure = s.exceptions?.summary?.encerramento,
    finished = !!closure && !state.queue.length && !s.syncPending;
  const statuses = new Map(
    s.stops.map((stop) => {
      const items = s.deliveries.filter((d) => d.stopId === stop.id),
        isDelivered = (d) =>
          deliveryFinished(confirmed?.deliveries.find((original) => original.id === d.id) || {}),
        failed = (d) =>
          (confirmed?.exceptions?.occurrences || []).some(
            (r) =>
              r.operacao_id === d.id && r.tipo === "entrega_frustrada" && r.status !== "recusada",
          ),
        delivered = items.length > 0 && items.every(isDelivered),
        attended =
          delivered || (items.length > 0 && items.every((d) => isDelivered(d) || failed(d)));
      return [stop.id, { delivered, attended }];
    }),
  );
  const done = [...statuses.values()].filter((st) => st.attended).length,
    left = s.stops.length - done,
    header = app.querySelector("header");
  header.classList.toggle("route-finished", finished);
  header.classList.toggle("route-has-pending", closure?.status === "pendencias");
  header.querySelector("h1").textContent = finished
    ? "✓ Rota finalizada"
    : closure?.status === "pendencias"
      ? "Rota encerrada"
      : departed
        ? "Entregas"
        : "Coleta de caixas";
  header.querySelector("small").textContent = s.title || "Rota de hoje";
  const progress = document.createElement("div");
  progress.className = "route-progress";
  progress.setAttribute("role", "status");
  progress.setAttribute("aria-live", "polite");
  const boarded = s.stops.filter((stop) => {
    const items = confirmed?.deliveries.filter((d) => d.stopId === stop.id) || [];
    return (
      items.length &&
      items.every(
        (d) => d.codes.length && d.codes.every((code) => d.load?.coletadas.includes(code)),
      )
    );
  }).length;
  progress.innerHTML = finished
    ? `<strong>${done}/${s.stops.length} ${s.stops.length === 1 ? "loja atendida" : "lojas atendidas"}</strong><span>${Number(s.exceptions?.summary?.caixas_pendentes) ? `${s.exceptions.summary.caixas_pendentes} ${Number(s.exceptions.summary.caixas_pendentes) === 1 ? "caixa faltante" : "caixas faltantes"}` : "Encerramento confirmado"}</span>`
    : closure?.status === "pendencias"
      ? "<strong>Pendências com a gestão</strong><span>Encerramento registrado</span>"
      : !departed
        ? `<strong>${s.stops.length - boarded === 1 ? "Resta 1 loja" : `Restam ${s.stops.length - boarded} lojas`}</strong><span>${boarded} de ${s.stops.length} embarcadas</span>`
        : `<strong>${left === 1 ? "Resta 1 loja" : `Restam ${left} lojas`}</strong><span>${done} de ${s.stops.length} atendidas</span>`;
  header.append(progress);
  app.querySelector(".route-steps")?.remove();
  if (!departed) return;
  renderDeliveryList(s, statuses, finished);
}
function deliveryFinished(d) {
  return !!(d.load?.entregue_em || d.load?.descarga_finalizada_em);
}
function renderDeliveryList(s, statuses, finished) {
  const wrap = app.querySelector(".wrap");
  const selected = s.stops.find((st) => st.id === selectedStop);
  const dock = document.createElement("footer");
  dock.className = "action-dock";
  const refresh = app.querySelector('[data-act="refresh"]');
  app.querySelectorAll(".action-dock").forEach((el) => el.remove());
  const itemsFor = (stop) => s.deliveries.filter((d) => d.stopId === stop.id);
  const countFor = (stop) =>
    itemsFor(stop).reduce((n, d) => n + (d.load?.entregues.length || 0), 0);
  const totalFor = (stop) =>
    itemsFor(stop).reduce((n, d) => n + (d.load?.coletadas.length || 0), 0);
  if (!selected) {
    selectedStop = null;
    wrap.innerHTML = `<div class="delivery-store-list">${s.stops
      .map((stop) => {
        const status = statuses.get(stop.id),
          items = itemsFor(stop);
        const missing = items.reduce((n, d) => n + (d.load?.descarga_faltantes?.length || 0), 0);
        return `<div class="delivery-store-line ${status.attended ? "completed" : ""}"><button class="delivery-store-open" data-open-store="${esc(stop.id)}"><strong>${status.attended ? '<span class="store-check" aria-label="Entrega confirmada">✓</span> ' : ""}${esc(stop.name)}</strong><small>${status.attended ? (missing ? `Finalizada · ${missing} ${missing === 1 ? "caixa faltante" : "caixas faltantes"}` : "Concluída") : `${itemsFor(stop).some(d=>d.beverages?.length)?"Volumes":"Caixas"}: ${countFor(stop)} de ${totalFor(stop)}`}</small></button>${storeMap(stop)}</div>`;
      })
      .join("")}</div>`;
    const remaining = [...statuses.values()].filter((st) => !st.attended).length;
    dock.innerHTML = `<button data-finalize-route ${finished || remaining || busy || !online || state.queue.length || !s.stops.length || s.exceptions?.unavailable ? "disabled" : ""}>${finished ? "Rota finalizada" : "Finalizar rota"}</button>`;
    dock.querySelector("button").onclick = () => exceptionHooks().run(() => finishDriverRoute(s));
    wrap.querySelectorAll("[data-open-store]").forEach(
      (button) =>
        (button.onclick = () => {
          selectedStop = button.dataset.openStore;
          render();
          window.scrollTo(0, 0);
        }),
    );
  } else {
    const items = itemsFor(selected),
      closed = statuses.get(selected.id)?.attended;
    app.querySelector("header h1").textContent = selected.name;
    app.querySelector("header small").textContent =
      `Caixas: ${countFor(selected)} de ${totalFor(selected)}`;
    app.querySelector(".route-progress")?.remove();
    const back = document.createElement("button");
    back.className = "secondary top-action";
    back.textContent = "← Lojas";
    back.onclick = () => {
      selectedStop = null;
      render();
      window.scrollTo(0, 0);
    };
    app.querySelector("header .row").prepend(back);
    wrap.innerHTML = `<div class="delivery-box-list">${items.flatMap((d) => (d.load?.coletadas || []).map((code) => `<div class="delivery-box-line ${d.load.entregues.includes(code) ? "completed" : ""}"><strong>${d.load.entregues.includes(code) ? "✓ " : ""}${esc(volumeLabel(d,code))}</strong><span>${d.load.entregues.includes(code) ? "Desembarcada" : d.load.descarga_faltantes?.includes(code) ? "Não desembarcada" : "A desembarcar"}</span></div>`)).join("") || '<p class="muted">Nenhuma caixa embarcada para esta loja.</p>'}</div>${!closed && items.some((d) => d.load?.chegou_em && !deliveryFinished(d)) ? '<button class="secondary read-box-button" data-read-store>Ler QR Code</button>' : ""}`;
    const pendingDrinks=items.some(d=>d.load?.chegou_em&&(d.beverages||[]).some(b=>d.load.coletadas.includes(b.code)&&!d.load.entregues.includes(b.code)));
    if(pendingDrinks&&!closed){const b=document.createElement("button");b.className="secondary read-box-button";b.textContent="Conferir descarga das bebidas";b.onclick=()=>unloadBeverages(items).catch(e=>info("Descarga não confirmada",e.message,true));wrap.append(b);}
    if(!items.some(d=>d.codes.some(c=>!d.beverages?.some(b=>b.code===c))))wrap.querySelector("[data-read-store]")?.remove();
    const arrival = items.some((d) => !d.load?.chegou_em && !deliveryFinished(d));
    dock.innerHTML = `<button data-finish-store ${closed || busy || state.queue.length ? "disabled" : ""}>${closed ? "Loja finalizada" : arrival ? "Cheguei à loja" : "Finalizar loja"}</button>`;
    dock.querySelector("button").onclick = () =>
      act(arrival ? "arrival-store" : "finish-store", selected.id);
    wrap
      .querySelector("[data-read-store]")
      ?.addEventListener("click", () =>
        act("scan-unload", items.find((d) => !deliveryFinished(d)&&d.codes.some(c=>!d.beverages?.some(b=>b.code===c)))?.id),
      );
  }
  if (refresh) wrap.append(refresh); // The route menu below moves this action into its submenu.
  app.append(dock);
}
function storeMap(stop) {
  if (stop.latitude === null || stop.longitude === null) return "";
  const coords = `${Number(stop.latitude)},${Number(stop.longitude)}`;
  return `<details class="navigation-picker"><summary aria-label="Abrir mapa de ${esc(stop.name)}">Mapa ↗</summary><div class="stack"><a target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${coords}&travelmode=driving&dir_action=navigate">Google Maps ↗</a><a target="_blank" rel="noopener noreferrer" href="https://waze.com/ul?ll=${coords}&navigate=yes">Waze ↗</a></div></details>`;
}
function foregroundApi(title, path, payload) {
  return window.ymPwaProgress.run(title, () => api(path, payload));
}
async function reportDriverProblem(operationId = null) {
  const s = view(),
    d = s.deliveries.find((item) => item.id === operationId);
  const answer = await sheet(
    "Registrar ocorrência",
    `<label>O que aconteceu?<textarea name="reason" required minlength="5" maxlength="1000" placeholder="Descreva o problema"></textarea></label>`,
    "Enviar para a gestão",
  );
  if (!answer) return;
  const finishProgress = window.ymPwaProgress.begin("Registrando ocorrência…");
  try {
    const incident = {
      eventId: uid(),
      date: s.date,
      operationId: d?.id || null,
      kind: "outro",
      code: "",
      reason: String(answer.get("reason")).trim(),
      product: "",
      quantity: 0,
      photo: null,
      correction: null,
      occurredAt: new Date().toISOString(),
      position: await position(4000).catch(() => null),
    };
    if (incident.operationId)
      await enqueue(
        "incident",
        { id: incident.operationId },
        { eventId: incident.eventId, incident },
      );
    else
      await enqueue(
        "route-problem",
        { id: null },
        {
          eventId: incident.eventId,
          report: {
            eventId: incident.eventId,
            date: s.date,
            reason: incident.reason,
            position: incident.position,
          },
        },
      );
    await sync();
    info(
      "Ocorrência salva",
      state.queue.length
        ? "Registro preservado neste aparelho; aguarda conexão."
        : "A gestão recebeu o relato.",
    );
  } finally {
    finishProgress();
  }
}
async function finishDriverRoute(s) {
  // Recheck the authoritative summary: the user may have just delivered or the
  // manager may have reassigned a store while this screen was open.
  const extras = await foregroundApi(
    "Conferindo finalização…",
    "exceptions?date=" + encodeURIComponent(s.date),
  );
  const summary = extras?.summary;
  if (!summary || !Number.isInteger(summary.lojas_pendentes))
    throw Error("Não foi possível conferir o resumo da rota. Tente novamente.");
  if (summary.lojas_pendentes !== 0) {
    info(
      "Ainda há lojas para finalizar",
      `O servidor identificou ${summary.lojas_pendentes} loja(s) pendente(s). Atualize a rota e confira as entregas.`,
      true,
    );
    return;
  }
  const missing = Number(summary.caixas_pendentes) || 0;
  const reason = missing
    ? `Rota finalizada com ${missing} ${missing === 1 ? "caixa faltante" : "caixas faltantes"}.`
    : "Rota finalizada. Todas as lojas foram atendidas.";
  if (!(await sheet("Finalizar rota", `<p>${esc(reason)}</p>`, "Finalizar rota"))) return;
  await foregroundApi("Finalizando rota…", "close-route", { date: s.date, reason });
  await refresh();
}

function renderRoutePicker() {
  const routes = (state.availableRoutes || []).filter((r) => r.date === today());
  const pendingMessage = state.queue.some((e) => e.date !== today())
    ? "Há registros de dias anteriores aguardando envio. Sincronize para abrir a rota de hoje."
    : "Há registros pendentes. Sincronize antes de trocar de rota.";
  app.innerHTML = `<header><div class="row"><strong>YOUMART · MOTORISTA</strong><button class="top-action" data-picker-logout>Sair</button></div><h1>Escolher rota</h1></header>
    <div class="wrap route-choice"><p class="muted">Escolha sua rota de hoje para iniciar ou continuar.</p>
    ${!online ? '<p class="offline-label">Sem conexão · mostrando rotas de hoje salvas neste aparelho.</p>' : ""}
    ${state.queue.length ? `<p class="offline-label">${pendingMessage}</p>` : ""}
    ${routesError ? `<p class="offline-label" role="alert">${esc(routesError)}</p>` : ""}
    ${
      routesLoading && !routes.length
        ? '<p role="status">Consultando suas rotas…</p>'
        : !routes.length
          ? "<p>Nenhuma rota programada para hoje.</p>"
          : routes
              .map(
                (r) =>
                  `<button class="route-choice-card" data-choose-route="${esc(r.id)}" ${routesLoading || busy || (state.queue.length && r.id !== (state.selectedRouteId || state.snapshot?.testSessionId)) ? "disabled" : ""}><span><strong>${esc(r.name)}</strong><small>Hoje · ${r.stores} loja(s) · ${r.boxes} caixa(s)${r.beveragePacks?` - ${r.beveragePacks} fardos de bebidas`:""}</small><small>${r.status === "concluida" ? "✓ Rota finalizada" : r.status === "pendencias" ? "Encerrada com pendências" : r.departed ? "Continuar entregas" : "Coletar caixas"}</small></span><span aria-hidden="true">›</span></button>`,
              )
              .join("")
    }
    <button class="secondary" data-refresh-routes ${routesLoading || busy || !online ? "disabled" : ""}>${state.queue.length ? "Sincronizar registros" : "Atualizar rotas"}</button></div>`;
  app.querySelector("[data-picker-logout]").onclick = () => act("logout");
  app.querySelector("[data-refresh-routes]").onclick = async () => {
    await sync();
    await loadRoutes();
  };
  app.querySelectorAll("[data-choose-route]").forEach((button) => {
    button.onclick = async () => {
      if (routesLoading || choosingRoute) return;
      const choice = routes.find((r) => r.id === button.dataset.chooseRoute);
      if (
        !choice ||
        choice.date !== today() ||
        (state.queue.length &&
          choice.id !== (state.selectedRouteId || state.snapshot?.testSessionId))
      )
        return;
      if (!online && state.snapshot?.testSessionId !== choice.id)
        return info(
          "Conecte para abrir esta rota",
          "Somente a rota já salva neste aparelho está disponível offline.",
        );
      choosingRoute = true;
      app.querySelectorAll(".route-choice button, [data-picker-logout]").forEach((b) => {
        b.disabled = true;
      });
      interactionVersion++;
      state.selectedRouteId = choice.id;
      date = choice.date;
      selectedStop = null;
      routeChosen = true;
      try {
        await persist();
        await refresh();
      } catch (e) {
        routeChosen = false;
        info("Não foi possível abrir a rota", e.message, true);
      } finally {
        choosingRoute = false;
        render();
      }
    };
  });
}
async function loadRoutes() {
  if (routesLoading) return;
  routesLoading = true;
  routesError = "";
  render();
  try {
    if (online) {
      const result = await api("routes");
      if (result.userId !== state.userId)
        throw new Error("Entre novamente com sua conta de motorista.");
      state.availableRoutes = result.routes.filter((r) => r.date === today());
      await persist();
    } else if (
      !state.availableRoutes?.some((r) => r.date === today()) &&
      state.snapshot?.testSessionId &&
      state.snapshot.date === today()
    ) {
      const s = state.snapshot;
      state.availableRoutes = [
        {
          id: s.testSessionId,
          date: s.date,
          name: s.title || "Rota salva",
          stores: s.stops.length,
          boxes: s.deliveries.reduce((n, d) => n + d.codes.length, 0),
          departed: s.deliveries.some((d) => d.load?.saiu_em),
        },
      ];
    }
  } catch (e) {
    routesError = e.message;
  } finally {
    routesLoading = false;
    render();
  }
}
function exceptionHooks() {
  return {
    app,
    view,
    esc,
    sheet,
    info,
    enqueue,
    sync,
    refresh,
    api,
    position,
    pending: () => state.queue.length,
    run: async (work) => {
      if (acting) return;
      acting = true;
      interactionVersion++;
      try {
        await work();
      } catch (e) {
        info("Não foi possível concluir", e.message, true);
      } finally {
        acting = false;
        render();
      }
    },
    startTransfer: (r) => startScan("transfer", r),
  };
}
async function routeSnapshot(day) {
  const [route, exceptions] = await Promise.all([
    api("route?date=" + encodeURIComponent(day)),
    api("exceptions?date=" + encodeURIComponent(day)).catch(() => ({ unavailable: true })),
  ]);
  return { ...route, exceptions };
}
function enhanceMobile(s) {
  for (const link of app.querySelectorAll('a[href^="https://www.google.com/maps/dir/"]')) {
    const destination = new URL(link.href).searchParams.get("destination");
    const maps = new URL("https://www.google.com/maps/dir/");
    maps.search = new URLSearchParams({
      api: "1",
      destination,
      travelmode: "driving",
      dir_action: "navigate",
    });
    const waze = new URL("https://waze.com/ul");
    waze.search = new URLSearchParams({
      ll: destination,
      navigate: "yes",
      utm_source: "youmart_logistica",
    });
    const picker = document.createElement("details");
    picker.className = "navigation-picker";
    picker.innerHTML = `<summary>Abrir navegação ↗</summary><div class="stack"><a href="${esc(maps.href)}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a><a href="${esc(waze.href)}" target="_blank" rel="noopener noreferrer">Waze ↗</a></div>`;
    link.replaceWith(picker);
  }
  const departed =
    s.deliveries.some((d) => d.load?.saiu_em) || s.exceptions?.summary?.trajeto_iniciado;
  const status = document.createElement("div");
  status.className = `sync-status ${state.queue.some((e) => e.error) ? "needs-attention" : ""}`;
  status.setAttribute("role", "status");
  status.textContent = state.queue.some((e) => e.error)
    ? `Precisa de atenção · ${state.queue.length} registros no aparelho`
    : state.queue.length
      ? `${state.queue.length} registros salvos no aparelho`
      : online
        ? ""
        : "Sem conexão · registros serão salvos no aparelho";
  app.querySelector("header").after(status);
  status.hidden = online && !state.queue.length;
  let primary;
  if (!departed) {
    const section = app.querySelector(".collection-manifest");
    app.querySelector(".wrap > section.card").hidden = true;
    app.querySelector(".route-steps")?.remove();
    app.querySelector(".route-context")?.remove();
    app.querySelector(".wrap > footer").hidden = true;
    const header = app.querySelector("header");
    header.querySelector("h1").textContent = s.deliveries.some(d=>d.beverages?.length)?"Embarque da rota":"Coleta de caixas";
    header.querySelector("small").textContent =
      `${s.title || "Rota selecionada"}${s.date !== today() ? ` · Pendente de ${s.date.split("-").reverse().join("/")}` : ""}`;
    section.classList.add("simple-collection");
    const lines = document.createElement("div");
    const rows = [];
    for (const st of s.stops) {
      const items = s.deliveries.filter((d) => d.stopId === st.id),
        total = items.reduce((n, d) => n + d.codes.length, 0),
        collected = items.reduce((n, d) => n + (d.load?.coletadas.length || 0), 0);
      const available = items.length && items.every((d) => !d.blocked && d.codes.length),
        complete = total > 0 && collected === total;
      const reason =
        items.find((d) => d.blocked)?.blocked ||
        (items.length
          ? "Separação em andamento. Aguarde o CD liberar todas as caixas."
          : "Aguardando pedido e caixas prontas para esta rota.");
      const row = `<article class="collection-store ${complete ? "store-boarded" : ""}"><div><h2>${esc(st.name)}</h2><p>${esc(storeVolumeSummary(items))}${complete ? " · ✓ Embarque confirmado" : collected ? ` · ${collected} já embarcadas` : ""}</p></div>${complete ? '<span class="boarding-check" aria-label="Embarque confirmado">✓</span>' : available && items.some(d=>d.codes.some(c=>!d.beverages?.some(b=>b.code===c))) ? `<button data-store-load="${esc(st.id)}" ${busy ? "disabled" : ""}>Conferir embarque</button>` : available ? `<small>Conferir no total de bebidas da rota</small>` : `<details class="waiting-reason"><summary>Aguardando CD</summary><p>${esc(reason)}</p></details>`}</article>`;
      rows.push(row);
    }
    const drinks=s.deliveries.filter(d=>d.beverages?.length);
    if(drinks.length){const all=drinks.every(d=>d.beverages.every(b=>d.load?.coletadas.includes(b.code)));const sectionDrinks=document.createElement("section");sectionDrinks.className="collection-store";sectionDrinks.innerHTML=`<div><h2>Bebidas da rota</h2><p>Fardos soltos · ${all?"✓ Embarque confirmado":"Total consolidado de todas as lojas"}</p></div>${all?'':`<button data-board-beverages ${drinks.some(d=>d.blocked)||busy||!online?'disabled':''}>Conferir bebidas</button>`}`;sectionDrinks.querySelector("button")?.addEventListener("click",()=>boardBeverages(s));section.prepend(sectionDrinks);}
    lines.innerHTML = rows.join("");
    section.prepend(lines);
    lines.querySelectorAll("[data-store-load]").forEach((button) => {
      button.onclick = () => act("load-store", button.dataset.storeLoad);
    });
    const depart = app.querySelector('[data-act="depart"]');
    depart.hidden = !s.stops.length;
    const dock = document.createElement("footer");
    dock.className = "action-dock";
    dock.append(depart);
    app.append(dock);
    if (!s.stops.length)
      lines.innerHTML = '<p class="muted">Nenhum pedido ativo vinculado a esta rota.</p>';
  } else {
    for (const card of [...app.querySelectorAll(".wrap > section.card")].slice(1))
      card.hidden = false;
  }
  if (primary) {
    const dock = document.createElement("div");
    dock.className = "action-dock";
    const button = document.createElement("button");
    button.textContent = primary.textContent;
    button.disabled = primary.disabled;
    button.onclick = () => primary.click();
    dock.append(button);
    app.append(dock);
  }
}
async function login(e) {
  e.preventDefault();
  if (busy) return;
  if (state.queue.length) {
    info(
      "Registros pendentes",
      "Sincronize os registros da conta anterior antes de trocar de motorista.",
      true,
    );
    return;
  }
  busy = true;
  render();
  try {
    const f = new FormData(e.target);
    const data = await api("login", { email: f.get("email"), password: f.get("password") });
    state = { userId: data.userId, snapshot: null, queue: [] };
    await persist();
    date = today();
    routeChosen = false;
    await loadRoutes();
  } catch (err) {
    info("Não foi possível entrar", err.message, true);
  } finally {
    busy = false;
    render();
  }
}
function canRefreshQuietly() {
  return (
    bootReady &&
    routeChosen &&
    !choosingRoute &&
    online &&
    state.userId &&
    !document.hidden &&
    !busy &&
    !acting &&
    !scanBusy &&
    !scanner.open &&
    !notice.open &&
    !workflow.open &&
    !app.querySelector(".driver-options[open]") &&
    !state.queue.length &&
    !document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')
  );
}
async function refreshQuietly() {
  if (
    state.userId &&
    date !== today() &&
    !busy &&
    !acting &&
    !choosingRoute &&
    !scanBusy &&
    !scanner.open &&
    !workflow.open &&
    !notice.open
  ) {
    date = today();
    routeChosen = false;
    selectedStop = null;
    interactionVersion++;
    await loadRoutes();
    return;
  }
  if (refreshing || !canRefreshQuietly()) return;
  refreshing = true;
  const userId = state.userId,
    requestedDate = date,
    previous = state.snapshot,
    version = interactionVersion;
  try {
    const s = await routeSnapshot(requestedDate);
    // A resposta nunca pode substituir trabalho iniciado durante a consulta.
    if (
      !canRefreshQuietly() ||
      state.userId !== userId ||
      date !== requestedDate ||
      interactionVersion !== version ||
      state.snapshot !== previous ||
      s.userId !== userId
    )
      return;
    const scroll = { x: window.scrollX, y: window.scrollY };
    const expanded = [...app.querySelectorAll("details[open]")]
      .map((el) => el.dataset?.refreshKey || el.querySelector("li")?.textContent?.split(" ")[0])
      .filter(Boolean);
    const changed =
      JSON.stringify(s) !==
      JSON.stringify(
        previous &&
          Object.fromEntries(Object.entries(previous).filter(([key]) => key !== "fetchedAt")),
      );
    state.snapshot = { ...s, fetchedAt: new Date().toISOString() };
    await persist();
    // Não redesenha enquanto outra ação está usando a tela.
    if (changed && canRefreshQuietly()) {
      render();
      for (const el of app.querySelectorAll("details")) {
        const key = el.dataset?.refreshKey || el.querySelector("li")?.textContent?.split(" ")[0];
        if (key && expanded.includes(key)) el.open = true;
      }
      window.scrollTo(scroll.x, scroll.y);
    }
  } catch {
    // Falhas de consulta em segundo plano não interrompem a operação.
  } finally {
    refreshing = false;
  }
}
async function refresh() {
  const finishProgress = online ? window.ymPwaProgress.begin("Atualizando rota…") : () => {};
  try {
    interactionVersion++;
    if (date !== today()) {
      date = today();
      routeChosen = false;
      await loadRoutes();
      return;
    }
    if (!online) {
      render();
      return;
    }
    try {
      if (state.queue.length) {
        await sync();
        if (state.queue.length) return;
      }
      const s = await routeSnapshot(date);
      if (s.userId !== state.userId) throw new Error("A sessão pertence a outro motorista.");
      state.snapshot = { ...s, fetchedAt: new Date().toISOString() };
      await persist();
    } catch (e) {
      date = state.snapshot?.date || date;
      if (state.snapshot?.testSessionId !== state.selectedRouteId) routeChosen = false;
      info("Não foi possível atualizar", e.message, true);
    }
    render();
  } finally {
    finishProgress();
  }
}

async function enqueue(action, d, extra = {}) {
  if (state.snapshot?.date !== today())
    throw new Error(
      "Esta rota não é de hoje. Peça a reprogramação à gestão e escolha a rota do dia.",
    );
  interactionVersion++;
  const event = {
    eventId: uid(),
    operationId: d.id,
    date: state.snapshot.date,
    routeSessionId: state.selectedRouteId || state.snapshot.testSessionId,
    action,
    code: "",
    occurredAt: new Date().toISOString(),
    reason: "",
    minutesAgo: 0,
    position: null,
    ...extra,
  };
  state.queue.push(event);
  try {
    await persist();
  } catch (e) {
    state.queue.pop();
    throw new Error("Não foi possível salvar neste aparelho. Nenhum registro foi confirmado.");
  }
  render();
  return event;
}
let syncFlight = null;
function sync() {
  if (syncFlight) return syncFlight;
  syncFlight = sendQueuedEvents().finally(() => {
    syncFlight = null;
  });
  return syncFlight;
}
async function sendQueuedEvents() {
  if (busy || !online || !state.userId) return;
  interactionVersion++;
  busy = true;
  try {
    while (state.queue.length) {
      const e = state.queue[0];
      try {
        const { error, ...payload } = e;
        const result = [
          "partial-delivery",
          "route-problem",
          "finish-unloading",
          "wrong-route-box",
        ].includes(e.action)
          ? await api(e.action, { ...e.report, routeSessionId: e.routeSessionId })
          : e.action === "incident"
            ? await api("incidents", { ...e.incident, routeSessionId: e.routeSessionId })
            : e.action === "transfer-receipt"
              ? await api("receive-transfer", { ...e.receipt, routeSessionId: e.routeSessionId })
              : await api("event", payload);
        if (e.action === "wrong-route-box") e.response = result;
        const d = state.snapshot?.deliveries.find((d) => d.id === e.operationId);
        if (d && result.load) {
          d.load = result.load;
          if (
            result.load.entregue_em ||
            (result.load.descarga_finalizada_em && result.load.entregues.length)
          )
            d.stage = "entregue";
          else if (result.load.saiu_em) d.stage = "transito";
          else d.stage = "coletado";
        }
        if (state.snapshot && "syncPending" in result)
          state.snapshot.syncPending = result.syncPending;
        state.queue.shift();
        await persist();
      } catch (err) {
        e.error = err.message;
        await persist();
        break;
      }
    }
  } finally {
    busy = false;
    render();
  }
}
let confirmationPending = false;
async function confirmDeliveryEvent(event) {
  confirmationPending = true;
  const host = scanner.open ? scanner : workflow;
  const gate = document.createElement("section");
  gate.className = "confirmation-gate";
  gate.innerHTML =
    '<div role="status"><span class="confirmation-spinner" aria-hidden="true"></span><h2>Aguarde, sincronizando…</h2><p>Confirmando o desembarque no servidor.</p></div><button type="button" hidden>Tentar novamente</button>';
  const previous = [...host.children].map((el) => ({ el, hidden: el.hidden, inert: el.inert }));
  previous.forEach(({ el }) => {
    el.hidden = true;
    el.inert = true;
  });
  host.append(gate);
  if (!host.open) host.showModal();
  const preventClose = (e) => e.preventDefault();
  host.addEventListener("cancel", preventClose);
  const heading = gate.querySelector("h2"),
    message = gate.querySelector("p"),
    retry = gate.querySelector("button");
  try {
    while (state.queue.some((item) => item.eventId === event.eventId)) {
      heading.textContent = "Aguarde, sincronizando…";
      message.textContent = "Confirmando o desembarque no servidor.";
      gate.classList.remove("sync-failed");
      retry.hidden = true;
      try {
        await sync();
      } catch {}
      const pending = state.queue.find((item) => item.eventId === event.eventId);
      if (!pending) break;
      heading.textContent = "Desembarque ainda não confirmado";
      message.textContent = !online
        ? "Sem conexão. O registro está protegido neste aparelho. Reconecte para concluir."
        : pending.error || "Não foi possível confirmar agora. Tente novamente.";
      gate.classList.add("sync-failed");
      retry.hidden = false;
      await new Promise((resolve) => {
        const proceed = () => {
          retry.removeEventListener("click", proceed);
          removeEventListener("online", proceed);
          resolve();
        };
        retry.addEventListener("click", proceed);
        addEventListener("online", proceed, { once: true });
      });
    }
  } finally {
    host.removeEventListener("cancel", preventClose);
    gate.remove();
    previous.forEach(({ el, hidden, inert }) => {
      el.hidden = hidden;
      el.inert = inert;
    });
    confirmationPending = false;
    if (host === workflow) host.close();
    else if (!document.hidden && !document.querySelector("#camera-reader").hidden && !stream)
      await startCamera();
  }
}
addEventListener("beforeunload", (event) => {
  if (confirmationPending) {
    event.preventDefault();
    event.returnValue = "";
  }
});
async function act(action, id) {
  if (acting) return;
  interactionVersion++;
  acting = true;
  const s = view(),
    d = s?.deliveries.find((d) => d.id === id);
  try {
    if (action === "logout") {
      if (state.queue.length)
        return info("Há registros pendentes", "Sincronize os registros antes de sair.", true);
      await api("logout", {});
      state = { userId: null, snapshot: null, queue: [] };
      await persist();
      render();
    }
    if (action === "refresh") {
      await refresh();
    }
    if (action === "pending") {
      info(
        "Registros pendentes",
        state.queue
          .map(
            (e) =>
              `${{ load: "Coleta da caixa", unload: "Descarga da caixa", arrival: "Chegada à loja", deliver: "Entrega na loja", incident: "Ocorrência", "transfer-receipt": "Recebimento de transferência" }[e.action] || "Registro"} · ${e.code || e.incident?.code || e.receipt?.code || state.snapshot?.deliveries.find((d) => d.id === e.operationId)?.name || "Loja"}${e.error ? " — " + e.error : ""}`,
          )
          .join("\n"),
      );
      const content = document.querySelector("#notice-content");
      const retry = document.createElement("button");
      retry.textContent = "Tentar enviar novamente";
      retry.disabled = !online;
      retry.onclick = async () => {
        notice.close();
        await sync();
        await refresh();
      };
      content.append(retry);
      const reconnect = document.createElement("button");
      reconnect.textContent = "Entrar novamente com esta conta";
      reconnect.onclick = reauthenticate;
      content.append(reconnect);
    }
    if (action === "load-store") {
      const stop = view().stops.find((st) => st.id === id);
      if (!stop) throw new Error("Loja não encontrada na rota atual.");
      if (!online)
        throw new Error(
          "Conecte à internet para confirmar o embarque da loja. Nenhuma confirmação foi perdida.",
        );
      await sync();
      if (state.queue.length)
        throw new Error("Sincronize os registros pendentes antes de confirmar o embarque.");
      const items = view().deliveries.filter((item) => item.stopId === stop.id);
      if (!items.length || items.some((item) => item.blocked || !item.codes.length))
        throw new Error("Aguarde todas as caixas da loja ficarem prontas.");
      const total = items.reduce((n, item) => n + item.codes.length, 0);
      const pending = sheet(
        "Conferir embarque",
        `<p><strong>${esc(stop.name)}</strong></p><p class="muted">Marque cada caixa depois que ela subir no caminhão.</p><p id="boarding-progress" role="status" aria-live="polite">0 de ${total} caixas confirmadas</p><ul class="boarding-review">${items
          .flatMap((item) => item.codes.map(code=>({code,item})))
          .map(
            ({code,item}) =>
              `<li><label><input type="checkbox" name="boardedCodes" value="${esc(code)}" required aria-label="Confirmar embarque da caixa ${esc(code)}"><span>${esc(volumeLabel(item,code))}</span></label></li>`,
          )
          .join("")}</ul>`,
        "Confirmar embarque",
      );
      const inputs = [...workflow.querySelectorAll('input[name="boardedCodes"]')];
      const submit = workflow.querySelector('button[type="submit"]');
      const updateBoarding = () => {
        const count = inputs.filter((input) => input.checked).length;
        workflow.querySelector("#boarding-progress").textContent =
          `${count} de ${total} caixas confirmadas`;
        submit.disabled = count !== total;
        inputs.forEach((input) => input.closest("li").classList.toggle("checked", input.checked));
      };
      inputs.forEach((input) => input.addEventListener("change", updateBoarding));
      updateBoarding();
      const answer = await pending;
      if (!answer) return;
      const checked = new Set(answer.getAll("boardedCodes"));
      if (items.some((item) => item.codes.some((code) => !checked.has(code))))
        throw Error("Confirme individualmente cada caixa antes de registrar o embarque.");
      busy = true;
      render();
      try {
        await foregroundApi("Confirmando embarque…", "load-store", {
          date,
          stopId: stop.id,
          commandId: uid(),
          occurredAt: new Date().toISOString(),
          manifest: items.map((item) => ({ id: item.id, codes: item.codes })),
        });
        await refresh();
      } finally {
        busy = false;
      }
    }
    if (action === "arrival-store") {
      const finishProgress = window.ymPwaProgress.begin("Registrando chegada…");
      try {
        for (const item of s.deliveries.filter(
          (item) => item.stopId === id && !deliveryFinished(item) && !item.load?.chegou_em,
        ))
          await enqueue("arrival", item);
        await sync();
      } finally {
        finishProgress();
      }
    }
    if (action === "finish-store") {
      const target = s.deliveries.find((item) => item.stopId === id && !deliveryFinished(item));
      if (target) await finishDelivery(target);
    }
    if (action === "scan-unload") await startScan("unload", d);
    if (action === "arrival") {
      await enqueue("arrival", d);
      await sync();
    }
    if (action === "request-departure" || action === "depart") {
      if (!online) throw new Error("Conecte à internet para confirmar a saída.");
      await sync();
      if (state.queue.length) throw new Error("Sincronize as caixas antes de solicitar a saída.");
      const snapshot = view();
      const ready = snapshot.departure
        ? snapshot.departure.complete || snapshot.departure.request?.status === "aprovado"
        : routeManifest(snapshot).every(
            (m) => m.pronta && m.previstas.length && m.coletadas.length === m.previstas.length,
          );
      if (action === "request-departure" || !ready) {
        const answer = await sheet(
          "Solicitar liberação de saída",
          `${manifestSummary(snapshot)}<label>Motivo<select name="category"><option>Separação ainda não pronta</option><option>Caixa não localizada</option><option>Horário limite da rota</option><option>Outro motivo</option></select></label><label>Observação<textarea name="reason" required minlength="5" maxlength="1000" placeholder="Explique o que impede a coleta completa"></textarea></label>`,
          "Enviar solicitação",
        );
        if (!answer) return;
        const reason = `${answer.get("category")}: ${String(answer.get("reason")).trim()}`;
        await foregroundApi("Enviando solicitação…", "request-departure", { date, reason });
      } else {
        if (
          !(await sheet(
            "Conferir saída do caminhão",
            `${manifestSummary(snapshot)}<p>Após confirmar, novas coletas ficam bloqueadas nesta rota.</p>${snapshot.departure?.request?.decisao ? `<p>Decisão da gestão: ${esc(snapshot.departure.request.decisao)}</p>` : ""}`,
            "Confirmar saída",
          ))
        )
          return;
        // Sem saída otimista/offline: só libera entregas após confirmação atômica no servidor.
        await foregroundApi("Iniciando trajeto…", "depart", {
          date,
          commandId: uid(),
          occurredAt: new Date().toISOString(),
        });
      }
      await refresh();
    }
    if (action === "deliver") await finishDelivery(d);
    if (action === "partial-delivery") {
      const missing = d.load.coletadas.filter((code) => !d.load.entregues.includes(code));
      const answer = await sheet(
        "Registrar entrega com falta",
        `<p>Caixas não descarregadas: <strong>${missing.map(esc).join(", ")}</strong></p><label>O que aconteceu?<textarea name="reason" required minlength="5" maxlength="1000"></textarea></label><p>A falta será enviada à gestão. As caixas ausentes continuam pendentes.</p>`,
        `Registrar falta em ${d.name}`,
      );
      if (answer) {
        const eventId = crypto.randomUUID();
        await enqueue("partial-delivery", d, {
          eventId,
          report: {
            eventId,
            operationId: d.id,
            date: s.date,
            reason: String(answer.get("reason")).trim(),
            position: await position(4000).catch(() => null),
          },
        });
        await sync();
        if (!state.queue.length) await refresh();
        else
          info(
            "Registro salvo no aparelho",
            "Conecte para confirmar a ocorrência e liberar a próxima loja.",
          );
      }
    }
  } catch (e) {
    info("Registro não concluído", e.message, true);
  } finally {
    acting = false;
    render();
  }
}
function position(timeout = 20000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("GPS não disponível"));
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          accuracy: p.coords.accuracy,
          capturedAt: new Date(p.timestamp).toISOString(),
        }),
      reject,
      { enableHighAccuracy: true, maximumAge: 0, timeout },
    );
  });
}
function meters(a, b) {
  const rad = Math.PI / 180,
    dl = (b.latitude - a.latitude) * rad,
    dn = (b.longitude - a.longitude) * rad,
    h =
      Math.sin(dl / 2) ** 2 +
      Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dn / 2) ** 2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h))));
}
async function finishDelivery(d) {
  const s = view(),
    st = s.stops.find((st) => st.id === d.stopId);
  const deliveries = s.deliveries.filter(
    (item) => item.stopId === d.stopId && !deliveryFinished(item),
  );
  const missing = deliveries.flatMap((item) =>
    item.load.coletadas.filter((code) => !item.load.entregues.includes(code)),
  );
  let p = null;
  busy = true;
  render();
  info("Verificando localização…", "Aguarde enquanto verificamos a distância até a loja.");
  document.querySelector("#close-notice").hidden = true;
  try {
    p = await position();
  } catch {
  } finally {
    busy = false;
    notice.close();
    document.querySelector("#close-notice").hidden = false;
  }
  const distance = p && st.latitude !== null && st.longitude !== null ? meters(p, st) : null;
  const outside = distance === null || p.accuracy > 100 || distance + p.accuracy > 200;
  let reason = "",
    minutesAgo = 0;
  if (outside) {
    const pending = sheet(
      "Conferir localização",
      `<p>${distance === null ? "Localização indisponível ou loja sem ponto cadastrado." : `Distância: ${distance} m · precisão ±${Math.round(p.accuracy)} m.`}</p><button type="button" class="secondary" id="retry-gps">Tentar localização novamente</button><p id="gps-result" role="status"></p><label>Motivo do registro fora do local<textarea name="reason" required minlength="5" maxlength="1000"></textarea></label><label>Há quantos minutos entregou?<input name="minutes" type="number" inputmode="numeric" min="0" max="720" step="1" value="0" required></label><p class="muted">Use 0 para uma entrega realizada agora.</p>`,
      "Revisar entrega",
    );
    document.querySelector("#retry-gps").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      const result = document.querySelector("#gps-result");
      result.textContent = "Verificando localização…";
      try {
        const fresh = await position();
        if (!workflow.open) return;
        p = fresh;
        const dist = st.latitude !== null && st.longitude !== null ? meters(p, st) : null;
        const valid = dist !== null && p.accuracy <= 100 && dist + p.accuracy <= 200;
        result.textContent = `${dist === null ? "Loja sem ponto cadastrado" : `Distância: ${dist} m · precisão ±${Math.round(p.accuracy)} m`}${valid ? " · Dentro do local" : " · Justificativa necessária"}`;
        workflow.querySelector('[name="reason"]').required = !valid;
      } catch {
        result.textContent =
          "Não foi possível obter a localização. Seu preenchimento foi preservado.";
      } finally {
        button.disabled = false;
      }
    };
    const answer = await pending;
    if (!answer) return;
    reason = String(answer.get("reason")).trim();
    minutesAgo = Number(answer.get("minutes"));
    if (!Number.isInteger(minutesAgo) || minutesAgo < 0 || minutesAgo > 720)
      return info("Tempo inválido", "Informe de 0 a 720 minutos.", true);
  }
  if (
    !(await sheet(
      `Finalizar loja`,
      `<h3>${esc(st.name)}</h3><p>Caixas desembarcadas: ${deliveries.reduce((n, item) => n + item.load.entregues.length, 0)} de ${deliveries.reduce((n, item) => n + item.load.coletadas.length, 0)}.</p>${missing.length ? `<p>Não foram desembarcadas:</p><ul>${missing.map((code) => `<li>${esc(code)}</li>`).join("")}</ul><p>A loja será finalizada com falta. As caixas continuarão registradas sob responsabilidade do caminhão.</p>` : ""}<p>${p && st.latitude !== null && st.longitude !== null ? `Distância: ${meters(p, st)} m · precisão ±${Math.round(p.accuracy)} m` : "Localização indisponível"}</p>${reason ? `<p>Motivo: ${esc(reason)}<br>Entrega há ${minutesAgo} minutos.</p>` : ""}`,
      `Finalizar loja`,
    ))
  ) {
    render();
    return;
  }
  const occurredAt = new Date().toISOString();
  if (new Date(occurredAt).getTime() - minutesAgo * 60000 < new Date(d.load.chegou_em).getTime()) {
    render();
    return info(
      "Horário anterior à chegada",
      "O tempo informado coloca a entrega antes do registro de chegada. Revise os minutos.",
      true,
    );
  }
  for (const item of deliveries) {
    if (
      new Date(occurredAt).getTime() - minutesAgo * 60000 <
      new Date(item.load.chegou_em).getTime()
    )
      throw Error("Horário anterior à chegada à loja. Revise os minutos.");
    const hasMissing = item.load.coletadas.some((code) => !item.load.entregues.includes(code));
    const eventId = uid();
    const savedEvent = hasMissing
      ? await enqueue("finish-unloading", item, {
          eventId,
          report: { eventId, operationId: item.id, date: s.date, position: p },
        })
      : await enqueue("deliver", item, { position: p, reason, minutesAgo, occurredAt });
    await confirmDeliveryEvent(savedEvent);
  }
  selectedStop = null;
  await refresh();
  info(
    "Loja finalizada",
    missing.length
      ? `Finalizada com ${missing.length} ${missing.length === 1 ? "caixa faltante" : "caixas faltantes"}. O registro foi enviado à gestão.`
      : "Caixas entregues. A loja aguarda o repositor.",
  );
}
function reauthenticate() {
  document.querySelector("#notice-content").innerHTML =
    '<h2>Reconectar motorista</h2><p>Use a mesma conta para enviar os registros preservados.</p><form id="relogin"><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Senha<input name="password" type="password" autocomplete="current-password" required></label><button>Reconectar</button></form>';
  document.querySelector("#relogin").onsubmit = async (e) => {
    e.preventDefault();
    const fields = new FormData(e.target);
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const result = await api("login", {
        email: fields.get("email"),
        password: fields.get("password"),
      });
      if (result.userId !== state.userId)
        throw new Error("Use a conta que registrou as caixas neste aparelho.");
      notice.close();
      await sync();
      await refresh();
    } catch (err) {
      info("Não foi possível reconectar", err.message, true);
    } finally {
      btn.disabled = false;
    }
  };
}
let cameraGeneration = 0;
let lastDetected = "";
function releaseCamera() {
  cameraGeneration++;
  clearTimeout(scanTask);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  const video = scanner.querySelector("video");
  video.pause();
  video.srcObject = null;
}
async function startScan(action, delivery) {
  document
    .querySelector("#scan-success")
    .getAnimations()
    .forEach((animation) => animation.cancel());
  scanFeedback("");
  scanContext = { action, delivery };
  document.querySelector("#scan-success").hidden = true;
  document.querySelector("#scan-progress").hidden = true;
  if (action === "unload") {
    const progress = unloadingProgress(view(), delivery.stopId);
    updateScanProgress(progress.count, progress.total);
  }
  lastDetected = "";
  document.querySelector("#scanner-title").textContent =
    action === "transfer"
      ? "Receber transferência"
      : action === "unload"
        ? "Descarregar caixa"
        : `Coletar · ${delivery.name}`;
  document.querySelector("#manual").reset();
  setScanMode(false);
  scanner.showModal();
  await startCamera();
}
function setScanMode(manual) {
  releaseCamera();
  document.querySelector("#camera-reader").hidden = manual;
  document.querySelector("#manual").hidden = !manual;
  document.querySelector("#camera-mode").hidden = !manual;
  document.querySelector("#scan-hint").textContent = manual
    ? "Digite o código impresso na etiqueta."
    : "Aponte para o QR Code da etiqueta.";
}
async function startCamera() {
  const generation = cameraGeneration;
  const current = () => !document.hidden && scanner.open && generation === cameraGeneration;
  document.querySelector("#scan-hint").textContent = "Aponte para o QR Code da etiqueta.";
  try {
    if (!("BarcodeDetector" in window))
      throw new Error(
        "Este navegador não lê QR pela câmera. Use o Chrome no Android ou informe o código da etiqueta.",
      );
    const formats = await BarcodeDetector.getSupportedFormats();
    if (!current()) return;
    if (!formats.includes("qr_code"))
      throw new Error("Leitor QR indisponível; informe o código da etiqueta.");
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    const acquired = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 720 }, height: { ideal: 720 } },
      audio: false,
    });
    if (!current()) {
      acquired.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = acquired;
    const video = scanner.querySelector("video");
    video.srcObject = stream;
    await video.play();
    const frame = async () => {
      if (!current()) return;
      if (!scanBusy && video.readyState >= 2) {
        try {
          const codes = await detector.detect(video);
          if (!current()) return;
          if (!codes[0]?.rawValue) lastDetected = "";
          if (codes[0]?.rawValue && codes[0].rawValue !== lastDetected) {
            lastDetected = codes[0].rawValue;
            await registerCode(codes[0].rawValue);
          }
        } catch {}
      }
      if (current()) scanTask = setTimeout(frame, 200);
    };
    frame();
  } catch (e) {
    if (current()) {
      releaseCamera();
      document.querySelector("#scan-hint").textContent = e.message;
    }
  }
}
function stopScan() {
  if (confirmationPending) return;
  releaseCamera();
  scanner.close();
}
document.querySelector("#close-scan").onclick = () => {
  if (!scanBusy) stopScan();
};
scanner.addEventListener("cancel", (event) => {
  event.preventDefault();
  if (!scanBusy) stopScan();
});
scanner.addEventListener("close", () => {
  releaseCamera();
  void refreshQuietly();
});
document.querySelector("#manual-mode").onclick = () => {
  setScanMode(true);
  document.querySelector("#manual input").focus();
};
document.querySelector("#camera-mode").onclick = () => {
  document.activeElement?.blur();
  setScanMode(false);
  document.querySelector("#close-scan").focus();
  startCamera();
};
document.querySelector("#manual").onsubmit = (e) => {
  e.preventDefault();
  registerCode(new FormData(e.target).get("code"));
};
async function registerCode(raw) {
  if (scanBusy) return;
  scanBusy = true;
  document.querySelector("#close-scan").disabled = true;
  try {
    const code = String(raw).trim().toUpperCase(),
      s = view();
    if (scanContext.action === "transfer") {
      const transfer = scanContext.delivery;
      if (
        transfer.dados?.recebidas?.includes(code) ||
        state.queue.some(
          (e) =>
            e.action === "transfer-receipt" &&
            e.receipt.id === transfer.id &&
            e.receipt.code === code,
        )
      ) {
        scanFeedback(`Caixa ${code} já conferida neste recebimento.`);
        return;
      }
      if (!transfer.dados?.caixas_transferencia?.includes(code)) {
        scanFeedback("Esta etiqueta não pertence à transferência autorizada. Confira a caixa.");
        return;
      }
      const receipt = { date: s.date, id: transfer.id, eventId: uid(), code };
      await enqueue(
        "transfer-receipt",
        { id: transfer.operacao_id },
        { eventId: receipt.eventId, receipt },
      );
      await sync();
      if (!state.queue.some((e) => e.eventId === receipt.eventId)) {
        transfer.dados.recebidas = [...(transfer.dados.recebidas || []), code];
        if (transfer.dados.recebidas.length === transfer.dados.caixas_transferencia.length) {
          stopScan();
          await refresh();
          info(
            "Transferência recebida",
            "Todas as caixas foram conferidas. A carga agora pertence a este caminhão.",
          );
          return;
        }
      }
      scanFeedback(
        `Caixa ${code} conferida para recebimento${state.queue.length ? " · aguardando sincronização" : " · confirmada"}`,
      );
      document.querySelector("#manual").reset();
      return;
    }
    if (scanContext.action === "load") {
      const belongs = s.deliveries.some(
        (item) => item.stopId === scanContext.delivery.id && item.codes.includes(code),
      );
      if (!belongs) {
        scanFeedback("Esta caixa não pertence a esta loja.");
        navigator.vibrate?.([200, 100, 200]);
        return;
      }
    }
    const d =
      scanContext.action === "unload"
        ? s.deliveries.find(
            (x) => x.stopId === scanContext.delivery.stopId && x.codes.includes(code),
          )
        : s.deliveries.find((x) => x.stopId === scanContext.delivery.id && x.codes.includes(code));
    if (scanContext.action === "unload" && (!d || !d.codes.includes(code))) {
      const destination = s.deliveries.find((x) => x.codes.includes(code));
      if (destination) {
        unloadWarning(
          `Esta caixa é da loja ${destination.name}. Continue lendo as caixas da loja selecionada.`,
          "Esta caixa não desce nesta loja",
        );
      } else {
        scanFeedback("Conferindo a rota da caixa…");
        const eventId = uid();
        const report = {
          eventId,
          date: s.date,
          stopId: scanContext.delivery.stopId,
          code,
          position: null,
        };
        const saved = await enqueue("wrong-route-box", { id: null }, { eventId, report });
        saved.report.position = await position(2000).catch(() => null);
        await persist();
        await sync();
        if (state.queue.some((e) => e.eventId === eventId)) {
          wrongRouteWarning(
            "O aviso está salvo no aparelho e será enviado à gestão quando a conexão voltar.",
            "Caixa não reconhecida nesta rota",
          );
        } else if (saved.response?.classification === "wrong-route") {
          wrongRouteWarning(
            `Esta caixa pertence a ${saved.response.destination.store}${saved.response.destination.route ? ` · ${saved.response.destination.route}` : ""}. A gestão recebeu o alerta.`,
            "Caixa em rota errada",
          );
        } else if (saved.response?.classification === "same-route") {
          unloadWarning(
            `Esta caixa é da loja ${saved.response.destination.store}. Atualize a rota antes de continuar.`,
            "Esta caixa não desce nesta loja",
          );
        } else
          unloadWarning(
            "Confira o código da etiqueta. Nenhuma entrega foi registrada.",
            "Etiqueta não encontrada",
          );
      }
      return;
    }
    if (scanContext.action === "unload" && d.blocked) {
      unloadWarning(d.blocked, "Caixa indisponível para descarga");
      return;
    }
    if (!d || !d.codes.includes(code) || d.blocked) {
      stopScan();
      info(
        "CAIXA NÃO É DESTE CAMINHÃO",
        d?.blocked ||
          "A etiqueta não pertence às lojas e cargas desta rota. Não carregue esta caixa.",
        true,
      );
      const content = document.querySelector("#notice-content");
      const direction = document.createElement("p");
      direction.textContent =
        "Mantenha esta caixa fora do carregamento. A gestão pode orientar a devolução ao CD ou autorizar uma transferência.";
      content.append(direction);
      const report = document.createElement("button");
      report.textContent = "Registrar ocorrência";
      report.className = "secondary";
      report.onclick = () => {
        notice.close();
        void exceptionHooks().run(() =>
          reportException(exceptionHooks(), { kind: "fora_rota", code }),
        );
      };
      content.append(report);
      if (online) {
        try {
          const located = await api(
            "box-location?date=" + encodeURIComponent(s.date) + "&code=" + encodeURIComponent(code),
          );
          if (located.destination && notice.open) {
            direction.textContent = `Esta caixa é da loja ${located.destination.store}. Rota: ${located.destination.route || "sem rota definida"}. Não carregue neste caminhão.`;
          }
        } catch {}
      }
      return;
    }
    if (scanContext.action === "unload" && d.load?.descarga_finalizada_em) {
      scanFeedback("Esta loja já foi finalizada. Solicite uma revisão à gestão.");
      return;
    }
    const list = scanContext.action === "load" ? d.load?.coletadas : d.load?.entregues;
    if (list?.includes(code)) {
      scanFeedback(
        `Caixa já ${scanContext.action === "unload" ? "descarregada nesta loja" : "coletada no CD"} · ${code} não foi contada novamente.`,
      );
      return;
    }
    if (scanContext.action === "unload" && !d.load?.coletadas.includes(code)) {
      stopScan();
      return info("CAIXA NÃO COLETADA", "Este volume não foi carregado neste caminhão.", true);
    }
    if (scanContext.action === "unload") {
      const issues = s.exceptions?.occurrences || [];
      const conflict = issues.find(
        (r) =>
          r.operacao_id === d.id &&
          ((r.tipo === "transferencia" && r.status === "autorizada") ||
            (r.caixa === code &&
              ((r.tipo === "avaria" && ["aberta", "em_tratamento"].includes(r.status)) ||
                (r.dados?.tratamento === "retorno_cd" &&
                  ["autorizada", "resolvida"].includes(r.status))))),
      );
      if (conflict) {
        stopScan();
        return info(
          "Caixa com encaminhamento pendente",
          conflict.dados?.tratamento === "retorno_cd"
            ? "Esta caixa foi autorizada para retorno ao CD. Não registre como entrega."
            : conflict.tipo === "transferencia"
              ? "A transferência está em andamento. Aguarde a conferência do caminhão de destino."
              : "A avaria aguarda decisão da gestão. A leitura de descarga foi bloqueada.",
          true,
        );
      }
    }
    const savedEvent = await enqueue(scanContext.action, d, { code });
    navigator.vibrate?.(100);
    const count =
      (scanContext.action === "load"
        ? view().deliveries.find((x) => x.id === d.id)?.load?.coletadas.length
        : view().deliveries.find((x) => x.id === d.id)?.load?.entregues.length) || 0;
    scanFeedback(
      `Caixa ${scanContext.action === "unload" ? "descarregada" : "coletada"} · ${d.name} · ${count}/${d.codes.length} · ${code} · salva no aparelho`,
    );
    document.querySelector("#manual").reset();
    const progress = scanContext.action === "unload" ? unloadingProgress(view(), d.stopId) : null;
    if (progress) {
      await confirmDeliveryEvent(savedEvent);
      await animateScanSuccess(progress.count, progress.total);
    } else await sync();
    scanFeedback(
      `Caixa ${scanContext.action === "unload" ? "descarregada" : "coletada"} · ${d.name} · ${count}/${d.codes.length} · ${code}${state.queue.length ? " · aguardando sincronização" : " · confirmada no servidor"}`,
    );
  } catch (e) {
    stopScan();
    info("Falha ao registrar", e.message, true);
  } finally {
    scanBusy = false;
    document.querySelector("#close-scan").disabled = false;
  }
}
addEventListener("online", async () => {
  online = true;
  if (!bootReady) return;
  await sync();
  if (routeChosen) await refreshQuietly();
  else await loadRoutes();
});
addEventListener("offline", () => {
  online = false;
  render();
});
let resumingOperation = false;
async function resumeOperation() {
  if (!bootReady || document.hidden || !state.userId || resumingOperation) return;
  if (confirmationPending) {
    if (online) await sync();
    return;
  }
  resumingOperation = true;
  const indicator = document.createElement("div");
  indicator.className = "resume-sync";
  indicator.setAttribute("role", "status");
  indicator.textContent = "Sincronizando…";
  ([...document.querySelectorAll("dialog[open]")].at(-1) || document.body).append(indicator);
  const block = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  document.addEventListener("click", block, true);
  document.addEventListener("submit", block, true);
  document.activeElement?.blur();
  const scroll = { x: scrollX, y: scrollY };
  try {
    while (
      busy ||
      (acting && !workflow.open && !notice.open && !scanner.open) ||
      scanBusy ||
      refreshing ||
      choosingRoute
    )
      await new Promise((resolve) => setTimeout(resolve, 80));
    if (document.hidden) return;
    if (!online) return;
    await sync();
    if (state.queue.length)
      throw Error("Há registros aguardando sincronização. Confira o aviso antes de continuar.");
    if (routeChosen && date === today()) {
      const fresh = await routeSnapshot(date);
      if (fresh.userId !== state.userId) throw Error("A sessão pertence a outro motorista.");
      state.snapshot = { ...fresh, fetchedAt: new Date().toISOString() };
      await persist();
      render();
      window.scrollTo(scroll.x, scroll.y);
    } else if (!workflow.open && !scanner.open && !notice.open) await loadRoutes();
    if (scanner.open && !document.querySelector("#camera-reader").hidden) {
      releaseCamera();
      lastDetected = "";
      await startCamera();
    }
  } catch (e) {
    if (scanner.open) scanFeedback(e.message);
    else info("Sincronização pendente", e.message, true);
  } finally {
    indicator.remove();
    document.removeEventListener("click", block, true);
    document.removeEventListener("submit", block, true);
    resumingOperation = false;
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    releaseCamera();
    return;
  }
  void resumeOperation();
});
setInterval(() => void refreshQuietly(), 20000);
navigator.serviceWorker?.register("/motorista/sw.js", { scope: "/motorista/" });
addEventListener("hashchange", () => {
  if (new URLSearchParams(location.hash.slice(1)).has("teste")) {
    bootReady = false;
    location.reload();
  }
});
try {
  await openDb();
  const testToken = new URLSearchParams(location.hash.slice(1)).get("teste");
  if (testToken) {
    history.replaceState(null, "", location.pathname + location.search);
    try {
      const result = await api("test-enter", {
        token: testToken,
        currentUserId: state.userId,
        hasPending: state.queue.length > 0,
      });
      if (result.userId !== state.userId)
        state = { userId: result.userId, snapshot: null, queue: [] };
      date = result.date;
      await persist();
    } catch (error) {
      testEntryError = error.message;
    }
  }
  bootReady = !testEntryError;
  render();
  if (bootReady && state.userId) {
    routesLoading = true;
    render();
    const unfinishedDelivery = state.queue.find((event) =>
      ["unload", "deliver", "finish-unloading"].includes(event.action),
    );
    if (unfinishedDelivery) await confirmDeliveryEvent(unfinishedDelivery);
    await sync();
    routesLoading = false;
    await loadRoutes();
  }
} catch (e) {
  app.innerHTML =
    '<div class="login"><h1>Armazenamento indisponível</h1><p>Libere o armazenamento do navegador para preservar os registros offline.</p></div>';
}
