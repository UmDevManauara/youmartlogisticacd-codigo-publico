(() => {
  const app = document.querySelector("#app"),
    sheet = document.querySelector("#sheet"),
    notice = document.querySelector("#notice");
  const esc = (x) =>
    String(x ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  let user = null,
    snapshot = null,
    current = null,
    busy = false,
    stream = null,
    timer = null,
    version = 0,
    box = null,
    chosenRoute = null,
    mandatoryReport = null,
    resumeReader = null,
    resuming = false,
    quantityContext = null,
    readerKind = null,
    catalog = null,
    syncingCounts = null,
    flowBack = null,
    flowScroll = new Map();
  const storageKey = (kind) => `ym-supply-${kind}:${user.id}`;
  function saved(kind) {
    return JSON.parse(localStorage.getItem(storageKey(kind)) || "null");
  }
  function remember(kind, value) {
    localStorage.setItem(storageKey(kind), JSON.stringify(value));
  }
  async function locate() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) =>
          resolve({
            latitude: p.coords.latitude,
            longitude: p.coords.longitude,
            accuracy: p.coords.accuracy,
            capturedAt: new Date().toISOString(),
          }),
        () => resolve(null),
        { maximumAge: 0, timeout: 4000, enableHighAccuracy: true },
      );
    });
  }
  async function resumeScanIntent() {
    mandatoryReport = saved("required-report");
    const intent = saved("scan-intent");
    if (intent && !mandatoryReport) {
      try {
        const result = await api("scan", intent);
        if (result.wrongStore) {
          remember("required-report", { ...result, storeId: intent.storeId });
          mandatoryReport = saved("required-report");
        }
        localStorage.removeItem(storageKey("scan-intent"));
      } catch (e) {
        showError(e);
      }
    }
    if (mandatoryReport) showMandatoryReport();
    else if (saved("box-guidance")) showBoxGuidance(saved("box-guidance"));
  }
  function showBoxGuidance(report) {
    openSheet(
      "O que fazer com esta caixa",
      `<div class="safe-box-guide">
        <div class="safe-box-scene" aria-hidden="true"><svg viewBox="0 0 320 150" fill="none">
          <path d="M24 18v106h272M260 18v106" stroke="#aac7bc" stroke-width="4" stroke-linecap="round"/>
          <rect x="47" y="32" width="112" height="70" rx="8" fill="#fff" stroke="#aac7bc" stroke-width="3"/>
          <path d="M47 58h112M47 80h112" stroke="#aac7bc" stroke-width="3"/>
          <path d="M63 42h15m20 0h15m20 0h10M63 69h15m20 0h15m20 0h10" stroke="#79aa97" stroke-width="9" stroke-linecap="round"/>
          <g class="safe-box-moving"><path d="m177 84 25-13 25 13v30l-25 13-25-13z" fill="#e7be76" stroke="#916b2e" stroke-width="3"/>
            <path d="m177 84 25 14 25-14m-25 14v29m-13-49 25 14" stroke="#916b2e" stroke-width="3"/></g>
          <g class="safe-box-confirmed"><circle cx="265" cy="84" r="19" fill="#118777"/><path d="m256 84 6 6 12-13" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>
        </svg></div>
        <p class="safe-box-code">${esc(report.code)} · destino: ${esc(report.destination)}</p>
        <h3>Deixe a caixa na loja, em segurança</h3>
        <p>Guarde-a fechada em um canto seguro de <strong>${esc(report.foundStore)}</strong>, separada das caixas para abastecimento.</p>
        <div class="safe-box-contact"><span class="safe-box-phone" aria-hidden="true">☎</span><span>Peça instruções ao setor de <strong>Logística da Youmart</strong>.</span></div>
        <p class="safe-box-limit">Não abra, não abasteça e não leve a caixa para outra loja sem orientação.</p>
        <small>A ocorrência já está registrada. A gestão vai orientar a recoleta e a nova rota.</small>
        <button id="ack-box-guidance">Entendi. Vou guardar e avisar a Logística</button>
      </div>`,
    );
    sheet.querySelector(".close").hidden = true;
    sheet.querySelector("#ack-box-guidance").onclick = () => {
      localStorage.removeItem(storageKey("box-guidance"));
      sheet.close();
    };
  }
  function showMandatoryReport() {
    if (!mandatoryReport) return;
    openSheet(
      "Caixa de outra loja encontrada",
      `<p class="error">${esc(mandatoryReport.code)} pertence a ${esc(mandatoryReport.destination)} e foi encontrada em ${esc(mandatoryReport.foundStore)}.</p><p><strong>Deixe a caixa na loja, em segurança, e peça instruções ao setor de Logística da Youmart.</strong></p><p>Ocorrência já registrada para a gestão. O conteúdo da caixa permanece bloqueado.</p><form id="required-report"><label>Descreva o que encontrou<textarea name="reason" required minlength="5" maxlength="1000">${esc(mandatoryReport.draft || "")}</textarea></label><button>Salvar relato e continuar</button></form>`,
    );
    sheet.querySelector(".close").hidden = true;
    sheet.querySelector("textarea").oninput = (e) => {
      mandatoryReport.draft = e.target.value;
      try {
        remember("required-report", mandatoryReport);
      } catch (error) {
        showError(error);
      }
    };
    sheet.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const finishProgress = window.ymPwaProgress.begin("Registrando ocorrência…");
      const button = e.target.querySelector("button");
      button.disabled = true;
      try {
        await api("incident", {
          eventId: mandatoryReport.incidentId,
          storeId: mandatoryReport.storeId,
          reason: new FormData(e.target).get("reason"),
        });
        remember("box-guidance", {
          code: mandatoryReport.code,
          destination: mandatoryReport.destination,
          foundStore: mandatoryReport.foundStore,
        });
        localStorage.removeItem(storageKey("required-report"));
        mandatoryReport = null;
        sheet.close();
        await refresh();
      } catch (e) {
        showError(e);
      } finally {
        finishProgress();
        busy = false;
        button.disabled = false;
      }
    };
  }
  function reportStore(storeId, initialReason = "") {
    const eventId = crypto.randomUUID();
    openSheet(
      "Registrar ocorrência",
      `<form class="stack">${initialReason ? `<p class="muted">${esc(initialReason)}</p>` : ""}<label>O que aconteceu?<select name="kind"><option>Produto faltando</option><option>Produto diferente</option><option>Avaria</option><option>Problema na loja</option><option selected>Outro problema</option></select></label><label>Descreva o problema<textarea name="reason" required minlength="5" maxlength="800" placeholder="Conte o que encontrou e qual ajuda precisa."></textarea></label><button>Registrar ocorrência</button></form>`,
    );
    sheet.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const finishProgress = window.ymPwaProgress.begin("Registrando ocorrência…");
      try {
        const payload = {
          eventId,
          storeId,
          reason: `${new FormData(e.target).get("kind")}: ${initialReason}${new FormData(e.target).get("reason")}`,
          position: await locate(),
        };
        const queue = saved("reports") || [];
        queue.push(payload);
        remember("reports", queue);
        await flushReports();
        sheet.close();
        toast(
          saved("reports")?.length
            ? "Relato salvo no aparelho; aguardando conexão."
            : "Ocorrência registrada para a gestão.",
        );
      } catch (e) {
        showError(e);
      } finally {
        finishProgress();
        busy = false;
      }
    };
  }
  async function flushReports() {
    if (!user || !navigator.onLine) return;
    const queue = saved("reports") || [];
    while (queue.length) {
      try {
        await api("incident", queue[0]);
        queue.shift();
        remember("reports", queue);
      } catch {
        return;
      }
    }
  }
  let diagnosticSending = false,
    diagnosticTimer = null;
  const diagnosticText = (value) =>
    String(value)
      .replace(/https?:\/\/\S+/gi, "[url]")
      .replace(
        /(?:password|senha|access_token|refresh_token|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi,
        "[credential]",
      )
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
      .replace(/[A-Za-z0-9_+\/=-]{64,}/g, "[redacted]")
      .slice(0, 1000);
  function diagnostic(event, details = {}, level = "info", requestId) {
    if (!user) return;
    try {
      const queue = saved("diagnostics") || [];
      const activeBox =
        box &&
        snapshot?.stores
          ?.find((s) => s.id === current)
          ?.operations?.some((o) => o.id === box.operationId)
          ? box
          : null;
      queue.push({
        id: crypto.randomUUID(),
        event,
        level,
        at: new Date().toISOString(),
        requestId,
        storeId: current,
        operationId: activeBox?.operationId || null,
        boxCode: activeBox?.code || null,
        details: {
          ...Object.fromEntries(
            Object.entries(details).map(([k, v]) => [
              k,
              typeof v === "string" ? diagnosticText(v) : v,
            ]),
          ),
          version: "supply-v18",
        },
      });
      while (queue.length > 400) {
        const info = queue.findIndex((e) => e.level === "info");
        queue.splice(info < 0 ? 0 : info, 1);
      }
      remember("diagnostics", queue);
      clearTimeout(diagnosticTimer);
      diagnosticTimer = setTimeout(flushDiagnostics, 1200);
    } catch {}
  }
  async function flushDiagnostics() {
    if (diagnosticSending || !user || !navigator.onLine) return;
    diagnosticSending = true;
    try {
      for (let page = 0; page < 15; page++) {
        const events = (saved("diagnostics") || []).slice(0, 30);
        if (!events.length) break;
        const result = await fetch("/api/abastecimento/diagnostics", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-ym-supply": "1" },
          body: JSON.stringify({ events }),
          signal: AbortSignal.timeout(10000),
        });
        if (!result.ok) break;
        const ack = await result.json();
        const sent = new Set(events.map((e) => e.id));
        const ids = new Set((ack.saved || []).filter((id) => sent.has(id)));
        if (!ids.size) break;
        remember(
          "diagnostics",
          (saved("diagnostics") || []).filter((e) => !ids.has(e.id)),
        );
      }
    } catch {
    } finally {
      diagnosticSending = false;
    }
  }
  async function api(path, body) {
    const started = performance.now(),
      requestId = crypto.randomUUID(),
      resource = path.split("?")[0];
    let r;
    try {
      r = await fetch("/api/abastecimento/" + path, {
        signal: AbortSignal.timeout(path.startsWith("catalog?") ? 90000 : 30000),
        method: body === undefined ? "GET" : "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "x-ym-supply": "1",
          "x-ym-request-id": requestId,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      diagnostic(
        "api.network-failure",
        {
          resource,
          elapsedMs: Math.round(performance.now() - started),
          offline: !navigator.onLine,
        },
        "error",
        requestId,
      );
      throw Error(
        "A conexão demorou para responder. Sua conferência foi preservada. Tente novamente.",
      );
    }
    const data = await r.json();
    if (!r.ok) {
      const error = Error(
        data.error || "Não foi possível confirmar. Seus dados foram preservados.",
      );
      error.status = r.status;
      diagnostic(
        "api.failure",
        {
          resource,
          status: r.status,
          message: error.message,
          elapsedMs: Math.round(performance.now() - started),
        },
        "error",
        requestId,
      );
      throw error;
    }
    return data;
  }
  function toast(text) {
    notice.textContent = text;
    notice.hidden = false;
    setTimeout(() => (notice.hidden = true), 4500);
  }
  async function tuneCamera(media) {
    // Pede foco contínuo quando o aparelho/navegador oferece; ignora se não houver suporte.
    try {
      const track = media.getVideoTracks()[0];
      const caps = track?.getCapabilities?.();
      if (caps?.focusMode?.includes("continuous"))
        await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
    } catch {}
  }
  function releaseCamera() {
    clearTimeout(timer);
    if (stream) for (const track of stream.getTracks()) track.stop();
    stream = null;
  }
  function closeSheet() {
    if (busy || mandatoryReport) return;
    resumeReader = null;
    releaseCamera();
    sheet.close();
  }
  function openSheet(title, html) {
    flowBack = null;
    sheet.classList.remove("flow-screen", "product-workflow");
    resumeReader = null;
    readerKind = null;
    releaseCamera();
    sheet.innerHTML = `<div class="row"><h2 id="sheet-title">${esc(title)}</h2><button class="close" aria-label="Fechar">×</button></div>${html}<p class="error" role="alert" hidden></p>`;
    sheet.querySelector(".close").onclick = closeSheet;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    sheet.querySelector("#sheet-title").tabIndex = -1;
    sheet.querySelector("#sheet-title").focus({ preventScroll: true });
  }
  function openFlow(title, html, back = closeSheet, includeBox = true) {
    openSheet(title, html);
    sheet.classList.add("flow-screen");
    flowBack = back;
    const control = sheet.querySelector(".close");
    control.textContent = "‹";
    control.setAttribute("aria-label", "Voltar");
    control.onclick = () => {
      if (!busy && !resuming) back();
    };
    const store = snapshot?.stores.find((s) => s.id === current);
    sheet
      .querySelector(".row")
      .insertAdjacentHTML(
        "afterend",
        `<div class="flow-context">${esc(store?.name || "")}${box && includeBox && !title.includes(box.code) ? ` · ${esc(box.code)}` : ""}<span class="flow-sync" role="status">${navigator.onLine ? "Conectado" : "Salvo neste aparelho"}</span></div>`,
      );
    const options = document.createElement("details");
    options.className = "flow-options";
    options.innerHTML =
      '<summary aria-label="Mais opções da tarefa">⋮</summary><div class="menu"><button class="secondary" data-flow-report>Registrar ocorrência</button><button class="secondary" data-flow-help>Ajuda desta etapa</button><button class="secondary" data-flow-boxes>Voltar às caixas</button></div>';
    sheet.querySelector(".row").append(options);
    options.hidden = !!sheet.querySelector(".product-loading");
    if (
      box &&
      (saved("product-queue") || []).some(
        (q) => q.validation.operationId === box.operationId && q.validation.code === box.code,
      )
    ) {
      const pending = document.createElement("button");
      pending.className = "secondary";
      pending.textContent = "Revisar sincronização pendente";
      pending.onclick = reviewPendingCounts;
      options.querySelector(".menu").append(pending);
    }
    options.querySelector("[data-flow-report]").onclick = () =>
      reportStore(
        current,
        `${includeBox && box ? `Caixa ${box.code}. ` : ""}${includeBox && sheet.querySelector("#quantity-form") && quantityContext ? `Produto ${quantityContext.result.product.name}. ` : ""}`,
      );
    options.querySelector("[data-flow-help]").onclick = () => {
      const restore =
        sheet.querySelector("#quantity-form") && quantityContext
          ? () => showQuantity(quantityContext.result, quantityContext.barcode)
          : resumeReader || (() => (box ? showProducts() : closeSheet()));
      openSheet(
        "Conferência por caixa",
        '<p>Leia a etiqueta da caixa, confirme o código do produto e conte somente as unidades dentro desta caixa. Produtos de outras caixas são conferidos separadamente.</p><button id="help-return">Voltar à tarefa</button>',
      );
      sheet.querySelector("#help-return").onclick = restore;
    };
    options.querySelector("[data-flow-boxes]").onclick = closeSheet;
  }
  sheet.addEventListener("close", () => {
    if(window.ymSupplyCleaning) window.ymSupplyCleaning.active = false;
    resumeReader = null;
    releaseCamera();
    if (mandatoryReport) setTimeout(showMandatoryReport, 0);
  });
  sheet.addEventListener("cancel", (e) => {
    if (busy || mandatoryReport) e.preventDefault();
    else if (flowBack) {
      e.preventDefault();
      flowBack();
    } else {
      resumeReader = null;
      releaseCamera();
    }
  });
  function showError(error) {
    const target = sheet.open
      ? sheet.querySelector('[role="alert"]')
      : app.querySelector('[role="alert"]');
    if (target) {
      target.textContent = error.message || error;
      target.hidden = false;
    } else toast(error.message || error);
  }
  function login() {
    version++;
    current = null;
    box = null;
    user = null;
    snapshot = null;
    chosenRoute = null;
    mandatoryReport = null;
    app.innerHTML = `<section class="login"><img class="logo" src="youmart-logo.png" alt="Youmart"><h1>Abastecimento</h1><p class="muted">Entre com o acesso de repositor cadastrado pela gestão.</p><form class="stack"><label>E-mail<input name="email" type="email" autocomplete="username" required></label><label>Senha<input name="password" type="password" autocomplete="current-password" required></label><p role="alert" class="error" hidden></p><button>Entrar</button></form></section>`;
    app.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const button = e.target.querySelector("button");
      button.disabled = true;
      button.textContent = "Entrando…";
      try {
        const data = new FormData(e.target);
        await api("login", { email: data.get("email"), password: data.get("password") });
        await refresh();
      } catch (error) {
        showError(error);
      } finally {
        busy = false;
        if (button.isConnected) {
          button.disabled = false;
          button.textContent = "Entrar";
        }
      }
    };
  }
  function stats(store) {
    const ops = store.operations || [],
      pending = ops.filter((o) => o.stage !== "abastecido"),
      boxes = (pending.length ? pending : ops).flatMap((o) => o.boxes),
      arrived = boxes.filter((b) => b.delivered || b.received),
      checked = arrived.filter((b) => b.checked);
    const done = ops.length > 0 && ops.every((o) => o.stage === "abastecido");
    const waiting = boxes.some((b) => !(b.delivered || b.received));
    return {
      total: boxes.length,
      arrived: arrived.length,
      checked: checked.length,
      done,
      waiting,
      awaiting: boxes.length - arrived.length,
      canFinish:
        arrived.length > 0 &&
        checked.length === arrived.length &&
        !waiting &&
        !pending.some((o) => o.unlabelled),
    };
  }
  function label(store) {
    const s = stats(store);
    return s.done
      ? "Abastecimento concluído"
      : s.arrived
        ? s.checked
          ? "Em conferência"
          : "Aguardando abastecimento"
        : "Aguardando chegada da mercadoria";
  }
  function heading(title, subtitle, back = false) {
    const queued = user ? (saved("reports") || []).length : 0;
    return `<header><div class="app-identity"><strong>ABASTECIMENTO</strong><span class="sync-chip">${!navigator.onLine ? "Salvo neste aparelho" : queued ? "Sincronização pendente" : "Conectado"}</span></div><div class="task-heading">${back ? '<button class="close" id="back" aria-label="Voltar às lojas">‹</button>' : "<span></span>"}<h1>${esc(title)}</h1><button class="close" aria-label="Mais opções" id="menu">⋮</button></div><small>${esc(subtitle)}</small></header>${!navigator.onLine ? '<div class="banner">Sem conexão. As quantidades digitadas ficam salvas neste aparelho. Reconecte para confirmar.</div>' : ""}`;
  }
  function showTutorial(step = 0) {
    if (mandatoryReport) return;
    const steps = [
      ["Leia a caixa", "caixa", "Leia o QR da etiqueta para abrir a caixa da loja escolhida."],
      [
        "Confirme o produto",
        "produto",
        "Leia o código de barras do produto. Você pode escolher o nome na lista ou usar o leitor para localizar.",
      ],
      [
        "Conte somente esta caixa",
        "quantidade",
        "Digite a quantidade que encontrou dentro desta caixa. Não some produtos de outras caixas. Se houver diferença, reconte ou confirme o que encontrou.",
      ],
    ];
    const [title, asset, text] = steps[step];
    openSheet(
      title,
      `<div class="tutorial"><small>Como abastecer · ${step + 1} de 3</small><img class="tutorial-image" src="/abastecimento/tutorial-${asset}.svg" alt="${esc(title)}"><p>${esc(text)}</p><button id="tutorial-next">${step === 2 ? "Começar abastecimento" : "Próximo"}</button>${step ? '<button class="secondary" id="tutorial-back">Voltar</button>' : ""}</div>`,
    );
    sheet.querySelector("#tutorial-next").onclick = () => {
      if (step < 2) showTutorial(step + 1);
      else {
        remember("tutorial-v1", true);
        closeSheet();
      }
    };
    const back = sheet.querySelector("#tutorial-back");
    if (back) back.onclick = () => showTutorial(step - 1);
  }
  function bindMenu() {
    app.querySelector("#menu").onclick = () => {
      openSheet(
        "Opções",
        `<div class="menu">${current ? '<button id="store-report" class="secondary">Registrar ocorrência</button>' : ""}<button id="tutorial" class="secondary">Como abastecer</button><button id="update" class="secondary">Atualizar rota</button>${chosenRoute ? '<button id="choose-route" class="secondary">Escolher rota</button>' : '<button id="logout" class="secondary">Sair</button>'}</div>`,
      );
      const report = sheet.querySelector("#store-report");
      if (report) report.onclick = () => reportStore(current);
      sheet.querySelector("#tutorial").onclick = () => showTutorial();
      sheet.querySelector("#update").onclick = async () => {
        closeSheet();
        try {
          await window.ymPwaProgress.run("Atualizando rota…", () => refresh());
        } catch (e) {
          showError(e);
        }
      };
      const choose = sheet.querySelector("#choose-route");
      if (choose)
        choose.onclick = () => {
          sheet.close();
          current = null;
          chosenRoute = null;
          render();
        };
      const logout = sheet.querySelector("#logout");
      if (logout)
        logout.onclick = async () => {
          if (busy) return;
          busy = true;
          try {
            await api("logout", {});
            sheet.close();
            login();
          } catch (e) {
            showError(e);
          } finally {
            busy = false;
          }
        };
    };
  }
  function render() {
    if (!snapshot) return;
    const routes = snapshot.routes?.length
      ? snapshot.routes
      : snapshot.stores.length
        ? [
            {
              id: "today",
              name: `Rota ${user.name}`,
              date: snapshot.date,
              storeIds: snapshot.stores.map((s) => s.id),
            },
          ]
        : [];
    if (!chosenRoute || !routes.some((r) => r.id === chosenRoute)) {
      chosenRoute = null;
      current = null;
      app.innerHTML =
        heading("Escolher rota", snapshot.date.split("-").reverse().join("/")) +
        `<div class="wrap">${routes.map((r) => `<button class="card" data-route="${esc(r.id)}"><h3>${esc(r.name)}</h3><small>${r.date.split("-").reverse().join("/")} · ${r.storeIds.length} ${r.storeIds.length === 1 ? "loja" : "lojas"}</small></button>`).join("") || '<p class="empty">Nenhuma rota disponível para hoje.</p>'}<p role="alert" class="error" hidden></p></div>`;
      bindMenu();
      for (const button of app.querySelectorAll("[data-route]"))
        button.onclick = () => {
          chosenRoute = button.dataset.route;
          render();
          if (!saved("tutorial-v1")) showTutorial();
        };
      return;
    }
    const store = snapshot.stores.find((s) => s.id === current);
    if (store) return renderStore(store);
    current = null;
    const date = snapshot.date.split("-").reverse().join("/");
    app.innerHTML =
      heading(`Olá, ${user.name.split(" ")[0]}`, `Sua rota · ${date}`) +
      `<div class="wrap"><div class="row" style="margin:0 4px 18px"><h2>Lojas de hoje</h2><span class="muted">${snapshot.stores.length} locais</span></div>${
        snapshot.stores
          .filter((s) => routes.find((r) => r.id === chosenRoute).storeIds.includes(s.id))
          .map((s) => {
            const n = stats(s);
            return `<button class="card" data-store="${esc(s.id)}"><span class="badge ${n.done ? "done" : n.arrived ? "ready" : ""}">${label(s)}</span><h3>${esc(s.name)}</h3><small>${n.done ? "Concluído" : `Caixas previstas: ${n.total} · Conferidas: ${n.checked}`}</small></button>`;
          })
          .join("") ||
        '<p class="empty">Nenhuma loja de abastecimento na sua rota de hoje. Solicite à gestão a revisão do planejamento.</p>'
      }<p role="alert" class="error" hidden></p></div>`;
    bindMenu();
    for (const b of app.querySelectorAll("[data-store]"))
      b.onclick = () => enterStore(b.dataset.store);
    for (const storeButton of [...app.querySelectorAll("[data-store]")]) {
      const options = document.createElement("button");
      options.className = "store-options";
      options.setAttribute(
        "aria-label",
        `Opções de ${snapshot.stores.find((s) => s.id === storeButton.dataset.store).name}`,
      );
      options.textContent = "⋮";
      options.onclick = () => reportStore(storeButton.dataset.store);
      const wrapper = document.createElement("div");
      wrapper.className = "store-choice";
      storeButton.replaceWith(wrapper);
      wrapper.append(storeButton, options);
    }
  }
  function renderStore(store) {
    const s = stats(store);
    const boxRow = (o, b) =>
      `<div class="box-row row"><span><strong>${b.checked ? '<span class="box-confirmed-check" aria-hidden="true">✓</span> ' : ""}${esc(b.kind==="beverage"?b.name:b.code)}</strong><small>${o.stage === "abastecido" ? "Abastecida" : b.checked ? (b.differences ? "Conferida · divergência registrada" : "Conferida") : !b.delivered && !b.received ? "Aguardando chegada" : "Conferir caixa"}</small></span>${b.kind==="beverage"&&o.stage!=="abastecido"?`<button class="secondary" data-beverage-open="${esc(b.code)}">${b.checked?"Rever bebida":"Conferir bebida"}</button>`:""}${(b.delivered || b.received) && b.checked && o.stage !== "abastecido" ? `<details class="box-actions"><summary aria-label="Opções da caixa ${esc(b.code)}">⋮</summary><div class="menu"><button class="secondary" data-review="${esc(b.code)}">Rever conferência</button></div></details>` : ""}</div>`;
    const activeRows = store.operations
      .filter((o) => s.done || o.stage !== "abastecido")
      .flatMap((o) => o.boxes.map((b) => boxRow(o, b)))
      .join("");
    const completedRows = !s.done
      ? store.operations
          .filter((o) => o.stage === "abastecido")
          .flatMap((o) => o.boxes.map((b) => boxRow(o, b)))
      : [];
    app.innerHTML =
      heading(
        store.name,
        `${store.operations.some(o=>o.boxes.some(b=>b.kind==="beverage"))?"Volumes conferidos":"Caixas conferidas"}: ${s.checked} de ${s.total}${s.awaiting ? ` · ${s.awaiting} aguardando chegada` : ""}`,
        true,
      ) +
      `<div class="wrap store-task"><progress aria-label="Progresso das caixas previstas" max="${s.total || 1}" value="${s.checked}"></progress>${s.done ? '<section class="success"><span>✓</span><h2>Abastecimento concluído</h2></section>' : ""}<div class="box-rows">${activeRows}</div>${completedRows.length ? `<details class="task-info"><summary>Caixas já abastecidas (${completedRows.length})</summary>${completedRows.join("")}</details>` : ""}${store.operations.some((o) => o.unlabelled) ? '<p class="error">Há volumes sem etiqueta. Solicite revisão à gestão.</p>' : ""}${store.operations
        .filter((o) => o.job?.error)
        .map((o) => `<p class="banner">${esc(o.job.error)}</p>`)
        .join(
          "",
        )}<p class="error" role="alert" hidden></p><div class="task-action">${s.canFinish && !s.done ? '<button id="finish">Concluir abastecimento da loja</button><button id="scan" class="secondary">Abrir outra caixa</button>' : `<button id="scan" ${s.done ? 'class="secondary"' : ""}>Abrir caixa</button>`}</div>${s.awaiting ? '<details class="task-info"><summary>Mercadoria já está na loja?</summary><p>Leia as etiquetas para validar a chegada física. Todas as caixas previstas precisam ser conferidas para concluir.</p></details>' : ""}</div>`;
    bindMenu();
    app.querySelector("#back").onclick = () => {
      version++;
      current = null;
      render();
    };
    const scan = app.querySelector("#scan");
    if (scan) {
      scan.insertAdjacentHTML(
        "afterbegin",
        '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-right:8px"><path d="M4 6h4l2-3h4l2 3h4v15H4z"/><circle cx="12" cy="13" r="4"/></svg>',
      );
      scan.onclick = startScanner;
    }
    for(const b of app.querySelectorAll("[data-beverage-open]")) b.onclick=()=>resolveCode(b.dataset.beverageOpen);
    for (const b of app.querySelectorAll("[data-review]"))
      b.onclick = () => resolveCode(b.dataset.review);
    const finish = app.querySelector("#finish");
    if (finish) finish.onclick = () => {
      box = null; quantityContext = null;
      return window.ymSupplyCleaning.start({ store, user, api, openSheet, sheet, onComplete: () => confirmFinish(store) });
    };
  }
  async function refresh() {
    const generation = ++version;
    const data = await api("today");
    if (generation !== version) return;
    user = data.user;
    void flushDiagnostics();
    snapshot = data;
    render();
    await flushReports();
    await resumeScanIntent();
  }
  async function enterStore(storeId) {
    if (busy) return;
    current = storeId;
    version++;
    catalog = null;
    diagnostic("catalog.start");
    openSheet(
      "Atualizando lista de produtos",
      '<div class="product-loading" role="status"><span class="product-spinner"></span><p>Conferindo novidades e atualizando os códigos desta loja.</p></div>',
    );
    sheet.querySelector(".close").disabled = true;
    busy = true;
    try {
      if (!navigator.onLine) throw Error("Sem conexão");
      const previous = saved("catalog:" + storeId);
      let checkpoint = saved("catalog-sync:" + storeId),
        update;
      for (let step = 0; step < 3000; step++) {
        update = await api(
          "catalog?" +
            new URLSearchParams({
              storeId,
              staged: "1",
              ...(previous?.id ? { known: previous.id } : {}),
              ...(checkpoint?.cursor ? { cursor: checkpoint.cursor } : {}),
            }),
        );
        if (!update.pending) break;
        checkpoint = { cursor: update.cursor };
        remember("catalog-sync:" + storeId, checkpoint);
        const progress = sheet.querySelector(".product-loading p");
        if (progress)
          progress.textContent =
            update.phase === "changes"
              ? "Conferindo alterações do cadastro…"
              : `Atualizando produtos desta loja: ${update.checked} de ${update.total}.`;
      }
      if (update.pending)
        throw Error("A atualização ainda está em andamento. Tente novamente para continuar.");
      if (update.baseId) {
        if (update.baseId !== previous?.id) {
          localStorage.removeItem(storageKey("catalog-sync:" + storeId));
          throw Error("A lista salva mudou durante a atualização. Tente novamente.");
        }
        const products = new Map(previous.products.map((p) => [p.id, p]));
        for (const id of update.removed || []) products.delete(id);
        for (const p of update.upsert || []) products.set(p.id, p);
        catalog = { id: update.id, asOf: update.asOf, products: [...products.values()] };
      } else catalog = update;
      remember("catalog:" + storeId, catalog);
      void warmProductPhotos(catalog.products);
      localStorage.removeItem(storageKey("catalog-sync:" + storeId));
      diagnostic("catalog.updated", {
        count: catalog.products.length,
        changed: update.upsert?.length ?? catalog.products.length,
        removed: update.removed?.length || 0,
      });
      await refreshStore();
      sheet.close();
    } catch (e) {
      catalog = saved("catalog:" + storeId);
      if (catalog) {
        diagnostic("catalog.fallback", { offline: !navigator.onLine, message: e.message }, "warn");
        render();
        sheet.close();
        toast(
          "Usando lista salva em " +
            new Date(catalog.asOf).toLocaleString("pt-BR") +
            ". Sincronização pendente.",
        );
      } else {
        diagnostic("catalog.failed", { message: e.message }, "error");
        openSheet(
          "Lista de produtos indisponível",
          '<p>Não foi possível baixar os códigos. A conferência foi preservada.</p><button id="retry-catalog">Tentar novamente</button>',
        );
        sheet.querySelector("#retry-catalog").onclick = () => enterStore(storeId);
        showError(e);
      }
    } finally {
      busy = false;
    }
  }
  function identifyLocal(barcode, expectedLine, add, eventId) {
    const matches =
      catalog?.products?.filter((p) => p.barcodes.includes(String(barcode).trim())) || [];
    if (matches.length !== 1) return null;
    const product = matches[0];
    const existing = box.products.find(
      (p) =>
        Number(p.vmProductId) === product.id ||
        p.id === String(product.id) ||
        p.id === `extra:${product.id}`,
    );
    const id = existing?.id || `extra:${product.id}`;
    if (expectedLine && expectedLine !== id) return { wrongProduct: true, product };
    if (!existing && !add) return { needsAddition: true, product };
    return {
      local: true,
      barcode,
      catalogId: catalog.id,
      eventId,
      product: {
        ...product,
        id,
        vmProductId: product.id,
        imageUrl: product.imageUrl,
        extra: !existing || !!existing.extra,
        previousQuantity: existing?.previousQuantity,
        lineRevision: existing?.lineRevision || 0,
      },
    };
  }
  async function sendCount(entry) {
    if (catalog && entry.validation.storeId === current) entry.validation.catalogId = catalog.id;
    const validated = await api("product", entry.validation);
    if (!validated.ticket)
      throw Error("Atualize a lista e leia o produto novamente para sincronizar.");
    const result = await api("product-count", {
      ticket: validated.ticket,
      quantity: entry.quantity,
      acceptDifference: entry.acceptDifference,
    });
    return {
      ...result,
      product: {
        ...validated.product,
        lineRevision: (validated.product.lineRevision || 0) + (validated.alreadySaved ? 0 : 1),
      },
    };
  }
  async function syncCounts() {
    if (syncingCounts) return syncingCounts;
    syncingCounts = (async () => {
      while ((saved("product-queue") || []).length) {
        const entry = saved("product-queue")[0];
        entry.sent = true;
        const starting = saved("product-queue");
        starting[0] = entry;
        remember("product-queue", starting);
        diagnostic("sync.count-start", { lineId: entry.lineId, quantity: entry.quantity });
        const result = await sendCount(entry);
        diagnostic(
          "sync.count-result",
          { lineId: entry.lineId, status: result.saved ? 200 : 409 },
          result.saved ? "info" : "warn",
        );
        if (!result.saved)
          throw Error("Uma quantidade aguarda revisão. Abra o produto e confirme a divergência.");
        remember(
          "product-queue",
          (saved("product-queue") || []).filter(
            (q) => q.validation.eventId !== entry.validation.eventId,
          ),
        );
        if (
          box &&
          box.operationId === entry.validation.operationId &&
          box.code === entry.validation.code
        ) {
          const p = box.products.find((p) => p.id === entry.lineId);
          if (p)
            Object.assign(p, {
              pendingSync: false,
              mismatch: !!result.mismatch,
              lineRevision: result.product.lineRevision,
            });
        }
      }
    })();
    try {
      await syncingCounts;
    } finally {
      syncingCounts = null;
    }
  }
  function reviewPendingCounts() {
    const pending = (saved("product-queue") || []).filter(
      (q) => q.validation.operationId === box.operationId && q.validation.code === box.code,
    );
    openSheet(
      "Contagens salvas no aparelho",
      `<ul class="confirm-list">${pending.map((q) => `<li>${esc(box.products.find((p) => p.id === q.lineId)?.name || q.lineId)} · ${q.quantity} un.</li>`).join("")}</ul><p>Sincronize para confirmar. Se outra contagem mudou, você pode buscar a versão atual e recontar esta caixa. As quantidades digitadas permanecem como rascunho.</p><button id="retry-count-sync">Sincronizar</button><button class="secondary" id="rebase-counts">Atualizar e recontar esta caixa</button>`,
    );
    sheet.querySelector("#retry-count-sync").onclick = async () => {
      if (busy) return;
      busy = true;
      try {
        await syncCounts();
        showProducts();
      } catch (e) {
        showError(e);
      } finally {
        busy = false;
      }
    };
    sheet.querySelector("#rebase-counts").onclick = async () => {
      if (busy) return;
      busy = true;
      try {
        const latest = await api(
          "box?" +
            new URLSearchParams({ storeId: current, operationId: box.operationId, code: box.code }),
        );
        remember(
          "product-queue",
          (saved("product-queue") || []).filter(
            (q) => q.validation.operationId !== box.operationId || q.validation.code !== box.code,
          ),
        );
        box = latest;
        showProducts();
        toast("Versão atual carregada. Releia e conte os produtos desta caixa.");
      } catch (e) {
        showError(e);
      } finally {
        busy = false;
      }
    };
  }
  async function refreshStore() {
    if (!current) return;
    const storeId = current,
      generation = ++version;
    const data = await api("store?id=" + encodeURIComponent(storeId));
    if (generation !== version || storeId !== current) return;
    const index = snapshot.stores.findIndex((s) => s.id === storeId);
    snapshot.stores[index] = data;
    render();
  }
  function manual() {
    openFlow(
      "Digitar código da caixa",
      `<form class="stack"><label>Código da etiqueta<input id="code" autocomplete="off" autocapitalize="characters" required placeholder="YC-000001"></label><button>Localizar caixa</button></form>`,
      startScanner,
      false,
    );
    sheet.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      resolveCode(sheet.querySelector("#code").value);
    };
  }
  async function startScanner() {
    openFlow(
      "Ler QR da caixa",
      `<div class="camera"><video playsinline muted></video></div><p class="muted">Aponte para a etiqueta. A etiqueta precisa pertencer a esta loja.</p><div class="sheet-actions"><button id="manual" class="secondary">Digitar manualmente</button></div>`,
      closeSheet,
      false,
    );
    sheet.querySelector("#manual").onclick = manual;
    resumeReader = () => startScanner();
    readerKind = "box";
    try {
      if (!("BarcodeDetector" in window))
        throw Error("Leitor indisponível neste navegador. Use Digitar manualmente.");
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      const video = sheet.querySelector("video");
      const acquired = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      await tuneCamera(acquired);
      if (document.hidden || !sheet.open || video !== sheet.querySelector("video")) {
        acquired.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = acquired;
      video.srcObject = stream;
      await video.play();
      const detect = async () => {
        if (!stream || !sheet.open) return;
        try {
          const codes = await detector.detect(video);
          if (codes.length) {
            releaseCamera();
            await resolveCode(codes[0].rawValue);
            return;
          }
        } catch {}
        timer = setTimeout(detect, 220);
      };
      detect();
    } catch (error) {
      releaseCamera();
      showError(error);
    }
  }
  async function resolveCode(code) {
    if (busy) return;
    busy = true;
    let loading = false;
    releaseCamera();
    try {
      if (mandatoryReport) return showMandatoryReport();
      loading = true;
      openFlow(
        "Validando caixa…",
        '<div class="product-loading" role="status" aria-live="polite"><span class="product-spinner" aria-hidden="true"></span><p>Código lido. Aguarde a confirmação da caixa.</p></div>',
        closeSheet,
        false,
      );
      sheet.querySelector(".close").disabled = true;
      const oldIntent = saved("scan-intent");
      if (oldIntent && (oldIntent.code !== code || oldIntent.storeId !== current))
        throw Error(
          "Há uma etiqueta aguardando confirmação. Reconecte e atualize antes de ler outra caixa.",
        );
      const intent = oldIntent || {
        eventId: crypto.randomUUID(),
        storeId: current,
        code,
        position: await locate(),
      };
      remember("scan-intent", intent);
      const result = await api("scan", intent);
      if (result.wrongStore) {
        remember("required-report", { ...result, storeId: current });
        mandatoryReport = saved("required-report");
        localStorage.removeItem(storageKey("scan-intent"));
        showMandatoryReport();
        return;
      }
      localStorage.removeItem(storageKey("scan-intent"));
      box = result;
      await refreshStore();
      if (box.plannedDate && box.plannedDate < snapshot.date && !box.readOnly) {
        openSheet(
          "Caixa de uma data anterior",
          `<p>Esta caixa estava prevista para ${box.plannedDate.split("-").reverse().join("/")}. Você pode conferir e abastecer. A conclusão ficará destacada no Histórico.</p><button id="continue-old">Continuar conferência</button>`,
        );
        sheet.querySelector("#continue-old").onclick = showProducts;
      } else showProducts();
    } catch (error) {
      if (error.status && error.status < 500 && error.status !== 401)
        localStorage.removeItem(storageKey("scan-intent"));
      if (loading || !sheet.open)
        openSheet(
          "Caixa não disponível",
          '<button id="retry" class="secondary">Ler outra caixa</button>',
        );
      else if (sheet.querySelector(".camera"))
        sheet.querySelector(".camera").innerHTML =
          '<p class="error" style="margin:20px">CAIXA NÃO VALIDADA</p>';
      showError(error);
      navigator.vibrate?.([180, 80, 180]);
      const retry = sheet.querySelector("#retry");
      if (retry) retry.onclick = startScanner;
    } finally {
      busy = false;
    }
  }
  function draftKey() {
    return `ym-supply:${user.id}:${box.operationId}:${box.code}`;
  }
  function readDraft() {
    try {
      return JSON.parse(localStorage.getItem(draftKey()) || "null");
    } catch {
      return null;
    }
  }
  function productPhoto(product) {
    const source =
      product.imageUrl ||
      catalog?.products?.find((p) => p.id === Number(product.vmProductId))?.imageUrl;
    if (!source || !/^https:\/\//i.test(source)) return "";
    return `<img class="product-photo" src="${esc(source)}" alt="${esc(product.name)}" ${source.includes("/storage/v1/object/public/cd-product-images/") ? 'crossorigin="anonymous"' : ""} loading="lazy" onerror="this.hidden=true">`;
  }
  async function warmProductPhotos(products) {
    if (!("caches" in window) || !navigator.onLine) return;
    try {
      const cache = await caches.open("youmart-product-photos-v1");
      const urls = [
        ...new Set(
          products
            .map((p) => p.imageUrl)
            .filter((u) => u?.includes("/storage/v1/object/public/cd-product-images/")),
        ),
      ].slice(0, 350);
      let index = 0;
      await Promise.all(
        Array.from({ length: 3 }, async () => {
          while (index < urls.length) {
            const url = urls[index++];
            try {
              if (await cache.match(url)) continue;
              const response = await fetch(url, {
                mode: "cors",
                signal: AbortSignal.timeout(10000),
              });
              if (response.ok) await cache.put(url, response);
            } catch {}
          }
        }),
      );
      const keys = await cache.keys();
      for (const key of keys.slice(0, Math.max(0, keys.length - 350))) await cache.delete(key);
    } catch {}
  }
  function scannedBarcode(product) {
    return (
      readDraft()?.barcodes?.[product.id] ||
      product.validatedBarcode ||
      (product.counted
        ? catalog?.products?.find(
            (p) =>
              Number(p.id) ===
              Number(product.vmProductId || String(product.id).replace("extra:", "")),
          )?.barcodes?.[0]
        : null)
    );
  }
  function inlineValue(product) {
    return readDraft()?.counts?.[product.id] ?? product.previousQuantity ?? 0;
  }
  function dirtyQuantity(product) {
    const counts = readDraft()?.counts || {};
    return Object.hasOwn(counts, product.id) && counts[product.id] !== product.previousQuantity;
  }
  function hasUnsavedQuantities() {
    return box.products.some((p) => scannedBarcode(p) && dirtyQuantity(p));
  }
  async function withVerifiedProduct(product, action) {
    if (busy || resuming) return;
    const barcode = scannedBarcode(product);
    if (!barcode) {
      showProductDetails(product);
      return;
    }
    busy = true;
    const finish = window.ymPwaProgress.begin("Preparando quantidade…");
    let result;
    try {
      result =
        identifyLocal(barcode, product.id, !!product.extra, crypto.randomUUID()) ||
        (await api("product", {
          storeId: current,
          operationId: box.operationId,
          code: box.code,
          barcode,
          expectedLine: product.id,
          add: !!product.extra,
          eventId: crypto.randomUUID(),
          expectedRevision: product.lineRevision || 0,
          ...(catalog ? { catalogId: catalog.id } : {}),
        }));
      if (!result.product || result.unavailable || result.wrongProduct || result.needsAddition)
        throw Error("Não foi possível validar este produto. Confira o código novamente.");
    } catch (e) {
      showError(e);
    } finally {
      busy = false;
      finish();
    }
    if (result?.product && !result.unavailable && !result.wrongProduct && !result.needsAddition)
      action(result, barcode);
  }
  function showProductDetails(product) {
    const scanned = !!scannedBarcode(product);
    openFlow(
      product.name,
      `${productPhoto(product)}<p class="muted">${scanned ? "Código já conferido nesta caixa." : "Confira a embalagem e leia o código de barras para liberar a quantidade."}</p>${scanned ? '<button id="edit-verified">Ajustar quantidade</button>' : ""}<button class="scan-product-button" id="scan-selected">Ler código de barras</button>`,
      showProducts,
    );
    sheet.querySelector("#scan-selected").onclick = () => startProductReader(product.id);
    const edit = sheet.querySelector("#edit-verified");
    if (edit) edit.onclick = () => withVerifiedProduct(product, showQuantity);
  }
  function showProducts() {
    quantityContext = null;
    if (box.readOnly) {
      openSheet(
        box.kind==="beverage" ? `Bebidas · ${box.beverageName||"Conferência"}` : `Caixa ${box.code}`,
        `<p>Abastecimento já registrado. Consulta sem nova aplicação de estoque.</p>${box.products.map((p) => `<p>${esc(p.name)} · ${box.unverified?.includes(p.id) ? "Não conferido · não abastecido" : `${p.previousQuantity ?? box.previousCounts?.[p.id] ?? 0} un.`}</p>`).join("")}`,
      );
      return;
    }
    for (const entry of saved("product-queue") || []) {
      if (entry.validation.operationId !== box.operationId || entry.validation.code !== box.code)
        continue;
      let p = box.products.find((p) => p.id === entry.lineId);
      if (!p) {
        const known = catalog?.products?.find((p) => p.barcodes.includes(entry.validation.barcode));
        if (known) {
          p = { id: entry.lineId, name: known.name, vmProductId: known.id, extra: true };
          box.products.push(p);
        }
      }
      if (p)
        Object.assign(p, {
          counted: true,
          previousQuantity: entry.quantity,
          pendingSync: true,
          validatedBarcode: entry.validation.barcode,
        });
    }
    const pending = box.products.filter((p) => !p.counted);
    const rows = box.products
      .map((p) => {
        const adjustable = !!scannedBarcode(p),
          dirty = dirtyQuantity(p);
        return `<article class="box-product-row ${p.extra ? "extra" : p.mismatch ? "divergent" : p.counted ? "counted" : ""}" data-line="${esc(p.id)}">
        <button class="product-choice secondary" data-product="${esc(p.id)}"><span class="check" aria-hidden="true">${p.counted ? "✓" : ""}</span>${productPhoto(p)}<span class="product-text"><strong>${esc(p.name)}</strong><small>${p.extra ? "Adicionado · " : ""}${p.counted ? `${p.previousQuantity} un. registradas nesta caixa` : "Não conferido"}${p.pendingSync ? " · Salvo no aparelho" : ""}</small></span></button>
        ${adjustable ? `<div class="inline-quantity"><button class="secondary" data-inline-minus="${esc(p.id)}" aria-label="Diminuir ${esc(p.name)}">−</button><input data-inline-quantity="${esc(p.id)}" aria-label="Quantidade de ${esc(p.name)} na lista" type="number" inputmode="numeric" min="0" max="1000000" step="1" value="${inlineValue(p)}" readonly><button class="secondary" data-inline-plus="${esc(p.id)}" aria-label="Aumentar ${esc(p.name)}">+</button><button data-inline-save="${esc(p.id)}" ${p.counted && !dirty ? "hidden" : ""}>Salvar</button></div>` : '<small class="scan-required">Leia o código para liberar a quantidade</small>'}
      </article>`;
      })
      .join("");
    openFlow(
      `Caixa ${box.code}`,
      `<div class="product-caption">${pending.length ? `${pending.length} ${pending.length === 1 ? "produto para conferir" : "produtos para conferir"}` : "Todos os produtos conferidos"}</div><div class="product-list">${rows}</div><footer class="product-dock"><small id="inline-save-hint" ${hasUnsavedQuantities() ? "" : "hidden"}>Salve as quantidades alteradas antes de finalizar.</small><button id="read-product" class="scan-product-button">Escanear produto</button><button id="review-box" ${hasUnsavedQuantities() ? "disabled" : ""}>Finalizar caixa</button></footer>`,
    );
    sheet.classList.add("product-workflow");
    if(box.kind==="beverage")sheet.querySelector("#review-box").textContent="Concluir conferência da bebida";
    const rememberScroll = () =>
      flowScroll.set(box.code, sheet.querySelector(".product-list").scrollTop);
    sheet.querySelector("#read-product").onclick = () => {
      rememberScroll();
      startProductReader();
    };
    sheet.querySelector("#review-box").onclick = confirmBox;
    for (const button of sheet.querySelectorAll("[data-product]"))
      button.onclick = () => {
        rememberScroll();
        showProductDetails(box.products.find((p) => p.id === button.dataset.product));
      };
    const updateControls = () => {
      for (const button of sheet.querySelectorAll("[data-inline-save]")) {
        const p = box.products.find((p) => p.id === button.dataset.inlineSave);
        button.hidden = p.counted && !dirtyQuantity(p);
      }
      const dirty = hasUnsavedQuantities();
      sheet.querySelector("#review-box").disabled = dirty;
      sheet.querySelector("#inline-save-hint").hidden = !dirty;
    };
    for (const input of sheet.querySelectorAll("[data-inline-quantity]")) {
      input.onpointerdown = () => {
        input.readOnly = false;
      };
      input.oninput = () => {
        const old = readDraft() || {};
        localStorage.setItem(
          draftKey(),
          JSON.stringify({
            ...old,
            revision: box.revision,
            counts: {
              ...old.counts,
              [input.dataset.inlineQuantity]: input.value === "" ? null : Number(input.value),
            },
          }),
        );
        updateControls();
      };
    }
    for (const [attr, delta] of [
      ["inlineMinus", -1],
      ["inlinePlus", 1],
    ])
      for (const button of sheet.querySelectorAll(
        `[data-${attr === "inlineMinus" ? "inline-minus" : "inline-plus"}]`,
      ))
        button.onclick = () => {
          const row = button.closest("[data-line]"),
            input = row.querySelector("[data-inline-quantity]");
          input.value = String(Math.max(0, Math.min(1000000, Number(input.value || 0) + delta)));
          input.dispatchEvent(new Event("input"));
        };
    for (const button of sheet.querySelectorAll("[data-inline-save]"))
      button.onclick = () => {
        const p = box.products.find((p) => p.id === button.dataset.inlineSave),
          quantity = readDraft()?.counts?.[p.id] ?? inlineValue(p);
        if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1000000) {
          showError(Error("Informe uma quantidade inteira válida."));
          return;
        }
        rememberScroll();
        void withVerifiedProduct(p, (result) => saveProductCount(result, quantity, false));
      };
    requestAnimationFrame(() => {
      const list = sheet.querySelector(".product-list");
      if (list) list.scrollTop = flowScroll.get(box.code) || 0;
    });
  }
  function confirmBox() {
    if (busy || hasUnsavedQuantities()) return;
    const pending = box.products.filter((p) => !p.counted);
    const rows = box.products
      .map(
        (p) =>
          `<li class="${p.extra ? "extra" : p.mismatch || !p.counted ? "divergent" : ""}"><span class="confirm-name">${esc(p.name)}<small>${p.extra ? "Adicionado" : !p.counted ? "Não conferido" : p.mismatch ? "Diferente da picklist" : "Conferido"}</small></span><strong>${p.counted ? `${p.previousQuantity} un.` : "—"}</strong></li>`,
      )
      .join("");
    openFlow(
      "Revisar caixa",
      `<div class="product-review-list"><ul class="confirm-list">${rows}</ul>${pending.length ? '<p class="muted">Estes produtos não foram conferidos e não serão abastecidos:</p><ul class="unchecked-list">' + pending.map((p) => `<li>${esc(p.name)}</li>`).join("") + '</ul><label class="unchecked-ack"><input type="checkbox" id="ack-unchecked">Estou ciente e quero continuar sem estes produtos.</label>' : ""}</div><footer class="product-dock"><button id="complete-box" ${pending.length ? "disabled" : ""}>Finalizar caixa</button></footer>`,
      showProducts,
    );
    sheet.classList.add("product-workflow");
    const ack = sheet.querySelector("#ack-unchecked");
    if (ack)
      ack.onchange = () => {
        sheet.querySelector("#complete-box").disabled = !ack.checked;
      };
    sheet.querySelector("#complete-box").onclick = () => {
      if (pending.length && !ack?.checked) return;
      return completeBox(pending.length > 0);
    };
  }
  function startProductReader(expectedLine) {
    openFlow(
      "Ler código do produto",
      '<div class="camera"><video playsinline muted></video></div><p class="muted">Leia o código de barras da embalagem.</p><button id="manual-product" class="secondary">Digitar código</button>',
      showProducts,
    );
    resumeReader = () => startProductReader(expectedLine);
    readerKind = "product";
    sheet.querySelector("#manual-product").onclick = () => {
      openFlow(
        "Código do produto",
        '<form><label>Código de barras<input name="barcode" required maxlength="100" autocomplete="off" inputmode="numeric"></label><button>Validar produto</button></form>',
        () => startProductReader(expectedLine),
      );
      sheet.querySelector("form").onsubmit = (e) => {
        e.preventDefault();
        resolveProductCode(new FormData(e.target).get("barcode"), expectedLine);
      };
    };
    void (async () => {
      try {
        if (!window.BarcodeDetector) throw Error("Use Digitar código neste navegador.");
        const formats = (await BarcodeDetector.getSupportedFormats()).filter((f) =>
          ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "qr_code"].includes(f),
        );
        if (!formats.length) throw Error("Use Digitar código neste navegador.");
        const detector = new BarcodeDetector({ formats });
        const video = sheet.querySelector("video");
        if (!video) return;
        const acquired = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        await tuneCamera(acquired);
        if (document.hidden || !sheet.open || video !== sheet.querySelector("video")) {
          acquired.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = acquired;
        video.srcObject = stream;
        await video.play();
        const detect = async () => {
          if (!stream || !sheet.open || video !== sheet.querySelector("video")) return;
          try {
            const result = await detector.detect(video);
            if (result.length) {
              releaseCamera();
              await resolveProductCode(result[0].rawValue, expectedLine);
              return;
            }
          } catch {}
          timer = setTimeout(detect, 220);
        };
        void detect();
      } catch (e) {
        showError(e);
      }
    })();
  }
  async function resolveProductCode(
    barcode,
    expectedLine,
    add = false,
    eventId = crypto.randomUUID(),
  ) {
    if (busy) return;
    busy = true;
    resumeReader = null;
    releaseCamera();
    openFlow(
      "Validando produto…",
      '<div class="product-loading" role="status" aria-live="polite"><span class="product-spinner" aria-hidden="true"></span><p>Código lido. Aguarde a confirmação do produto.</p></div>',
      showProducts,
    );
    sheet.querySelector(".close").disabled = true;
    try {
      diagnostic("barcode.read", {
        ...(/^\d{1,32}$/.test(String(barcode)) ? { barcode: String(barcode) } : {}),
        lineId: expectedLine,
        offline: !navigator.onLine,
      });
      const local = identifyLocal(barcode, expectedLine, add, eventId);
      diagnostic(
        local ? "barcode.local-match" : "barcode.not-in-cache",
        {},
        local ? "info" : "warn",
      );
      if (!local && !navigator.onLine)
        throw Error(
          "Código fora da lista salva. Conecte e atualize os produtos antes de validar este item.",
        );
      const result =
        local ||
        (await api("product", {
          storeId: current,
          operationId: box.operationId,
          code: box.code,
          barcode,
          expectedLine,
          add,
          eventId,
          ...(catalog ? { catalogId: catalog.id } : {}),
        }));
      if (result.unavailable) {
        diagnostic("barcode.unavailable", {}, "warn");
        openSheet(
          "Produto não disponível",
          '<p>Este produto não está disponível para esta loja. Deixe separado e registre uma ocorrência.</p><button id="report-product">Registrar ocorrência</button><button id="retry-product" class="secondary">Tentar novamente</button>',
        );
        sheet.querySelector("#report-product").onclick = () =>
          reportStore(
            current,
            `Produto não disponível para esta loja. Código ${barcode}, caixa ${box.code}. `,
          );
        sheet.querySelector("#retry-product").onclick = () => startProductReader(expectedLine);
        return;
      }
      if (result.wrongProduct) {
        diagnostic("barcode.different-product", { lineId: expectedLine }, "warn");
        showDifferentProduct(result.product, expectedLine, barcode, eventId);
        return;
      }
      if (result.needsAddition) {
        openSheet(
          "Adicionar produto?",
          `<p>${esc(result.product.name)} não está na lista desta caixa. Deseja adicioná-lo à conferência?</p><button id="add-product">Sim, adicionar</button><button id="retry-product" class="secondary">Tentar novamente</button>`,
        );
        sheet.querySelector("#add-product").onclick = () =>
          resolveProductCode(barcode, expectedLine, true, eventId);
        sheet.querySelector("#retry-product").onclick = () => startProductReader(expectedLine);
        return;
      }
      let product = box.products.find((p) => p.id === result.product.id);
      if (!product) {
        product = { ...result.product, counted: false };
        box.products.push(product);
      }
      product.validatedBarcode = barcode;
      const draft = readDraft() || {};
      localStorage.setItem(
        draftKey(),
        JSON.stringify({ ...draft, barcodes: { ...draft.barcodes, [product.id]: barcode } }),
      );
      showQuantity(result, barcode);
    } catch (e) {
      openSheet(
        "Falha ao validar produto",
        '<button id="retry-validation">Tentar novamente</button>',
      );
      sheet.querySelector("#retry-validation").onclick = () => startProductReader(expectedLine);
      showError(e);
    } finally {
      busy = false;
    }
  }
  function showDifferentProduct(found, expectedLine, barcode, eventId) {
    const selected = box.products.find((p) => p.id === expectedLine) || {
      name: "Produto selecionado",
    };
    const actual = { ...found, name: found?.name || "Produto lido", vmProductId: found?.id };
    const image = (p) =>
      productPhoto(p) ||
      '<img class="difference-placeholder" src="/abastecimento/tutorial-produto.svg" alt="Conferir a embalagem">';
    openFlow(
      "Produto diferente",
      `<div class="difference-comparison"><div><small>Você escolheu</small>${image(selected)}<strong>${esc(selected.name)}</strong></div><span class="difference-sign">≠</span><div><small>Você leu</small>${image(actual)}<strong>${esc(actual.name)}</strong></div></div><p>Confirme o produto que está nesta caixa. Ele será conferido separadamente; o produto escolhido não será substituído.</p><button id="use-different">Sim, conferir produto lido</button><button id="retry-product" class="secondary">Tentar novamente</button>`,
      showProducts,
    );
    sheet.querySelector("#retry-product").onclick = () => startProductReader(expectedLine);
    sheet.querySelector("#use-different").onclick = () =>
      resolveProductCode(barcode, undefined, true, eventId);
  }
  function showQuantity(result, barcode) {
    const product = result.product,
      cached = readDraft();
    const prior = cached?.counts?.[product.id] ?? product.previousQuantity ?? "";
    openFlow(
      product.name,
      `${productPhoto(product)}<p class="muted">${box.kind==="beverage"?"Conte somente as bebidas deste pedido, nesta loja.":`Quantidade somente na caixa ${esc(box.code)}.`}</p><form id="quantity-form"><label for="supply-quantity">Quantidade nesta caixa</label><div class="quantity-adjust"><button type="button" class="secondary" id="quantity-minus" aria-label="Diminuir quantidade">&minus;</button><input id="supply-quantity" name="quantity" aria-label="Quantidade de ${esc(product.name)}" type="number" inputmode="numeric" min="0" max="1000000" step="1" value="${prior}" readonly required><button type="button" class="secondary" id="quantity-plus" aria-label="Aumentar quantidade">+</button></div><button class="save-quantity">${product.extra && !box.products.find((p) => p.id === product.id)?.counted ? "Adicionar produto" : "Salvar quantidade"}</button></form>`,
      showProducts,
    );
    quantityContext = { result, barcode };
    const input = sheet.querySelector('[name="quantity"]');
    input.onpointerdown = () => {
      input.readOnly = false;
    };
    input.onkeydown = (event) => {
      if (event.key === "Enter" && input.readOnly) {
        event.preventDefault();
        input.readOnly = false;
      }
    };
    const saveDraft = () => {
      const old = readDraft();
      localStorage.setItem(
        draftKey(),
        JSON.stringify({
          ...old,
          revision: box.revision,
          counts: { ...old?.counts, [product.id]: input.value === "" ? null : Number(input.value) },
        }),
      );
    };
    input.oninput = () => {
      try {
        saveDraft();
      } catch (e) {
        showError(e);
      }
    };
    for (const [id, delta] of [
      ["quantity-minus", -1],
      ["quantity-plus", 1],
    ])
      sheet.querySelector("#" + id).onclick = () => {
        input.value = String(Math.max(0, Math.min(1000000, Number(input.value || 0) + delta)));
        input.dispatchEvent(new Event("input"));
      };
    sheet.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      try {
        saveDraft();
        void saveProductCount(result, Number(input.value), false);
      } catch (e) {
        showError(e);
      }
    };
  }
  async function saveProductCount(result, quantity, acceptDifference) {
    if (busy) return;
    // A inclusão do extra já foi confirmada; ele não tem quantidade original para recontar.
    // O servidor continua registrando o produto extra como divergência para a gestão.
    acceptDifference = acceptDifference || !!result.product.extra;
    busy = true;
    const finishProgress = window.ymPwaProgress.begin("Salvando quantidade…");
    for (const b of sheet.querySelectorAll("button")) b.disabled = true;
    try {
      if (result.local && !navigator.onLine) {
        if (!acceptDifference) {
          openSheet(
            "Conferência sem conexão",
            '<p>A quantidade ficará salva neste aparelho. A comparação com a picklist será feita ao sincronizar e qualquer diferença ficará registrada. Deseja recontar ou continuar assim mesmo?</p><button id="offline-recount" class="secondary">Recontar</button><button id="offline-save">Estou ciente. Salvar</button>',
          );
          sheet.querySelector("#offline-recount").onclick = () =>
            showQuantity(result, result.barcode);
          sheet.querySelector("#offline-save").onclick = () =>
            saveProductCount(result, quantity, true);
          return;
        }
        const entry = {
          lineId: result.product.id,
          quantity,
          acceptDifference: true,
          validation: {
            storeId: current,
            operationId: box.operationId,
            code: box.code,
            barcode: result.barcode,
            catalogId: result.catalogId,
            eventId: result.eventId,
            add: !!result.product.extra,
            expectedRevision: result.product.lineRevision || 0,
          },
        };
        const queue = saved("product-queue") || [];
        const index = queue.findIndex(
          (q) =>
            q.validation.operationId === box.operationId &&
            q.validation.code === box.code &&
            q.lineId === entry.lineId,
        );
        if (index >= 0) {
          if (queue[index].sent)
            throw Error(
              "Esta contagem aguarda confirmação do servidor. Sincronize antes de alterá-la.",
            );
          entry.validation.eventId = queue[index].validation.eventId;
          entry.validation.expectedRevision = queue[index].validation.expectedRevision;
          queue[index] = entry;
        } else queue.push(entry);
        remember("product-queue", queue);
        diagnostic(
          "count.queued-offline",
          { lineId: result.product.id, quantity, offline: true },
          "warn",
        );
        Object.assign(
          box.products.find((p) => p.id === result.product.id),
          { counted: true, previousQuantity: quantity, pendingSync: true },
        );
        showProducts();
        toast("Quantidade salva no aparelho. Aguardando sincronização.");
        return;
      }
      await syncCounts();
      const outcome = result.local
        ? await sendCount({
            quantity,
            acceptDifference,
            validation: {
              storeId: current,
              operationId: box.operationId,
              code: box.code,
              barcode: result.barcode,
              catalogId: result.catalogId,
              eventId: result.eventId,
              add: !!result.product.extra,
              expectedRevision: result.product.lineRevision || 0,
            },
          })
        : await api("product-count", { ticket: result.ticket, quantity, acceptDifference });
      const countResult = outcome;
      if (!countResult.saved) {
        diagnostic("count.mismatch", { lineId: result.product.id, quantity }, "warn");
        openSheet(
          "Quantidade divergente",
          '<p>A quantidade informada não corresponde à picklist. Deseja recontar ou salvar mesmo assim?</p><button id="recount" class="secondary">Recontar</button><button id="accept">Salvar mesmo assim</button>',
        );
        sheet.querySelector("#recount").onclick = () =>
          withVerifiedProduct(
            box.products.find((p) => p.id === result.product.id),
            showQuantity,
          );
        sheet.querySelector("#accept").onclick = () => saveProductCount(result, quantity, true);
        return;
      }
      const product = box.products.find((p) => p.id === result.product.id);
      diagnostic("count.saved", { lineId: result.product.id, quantity });
      product.counted = true;
      product.previousQuantity = quantity;
      product.mismatch = !!countResult.mismatch;
      product.lineRevision = countResult.product?.lineRevision ?? (product.lineRevision || 0) + 1;
      showProducts();
    } catch (e) {
      showError(e);
    } finally {
      finishProgress();
      busy = false;
      for (const b of sheet.querySelectorAll("button")) b.disabled = false;
      const complete = sheet.querySelector("#complete-box");
      if (complete) complete.disabled = false;
    }
  }
  async function completeBox(acknowledgeUnchecked = false) {
    if (busy || resuming) return;
    busy = true;
    const finishProgress = window.ymPwaProgress.begin("Concluindo conferência da caixa…");
    const complete = sheet.querySelector("#complete-box");
    if (complete) complete.disabled = true;
    try {
      await syncCounts();
      const result = await api("check", {
        storeId: current,
        operationId: box.operationId,
        code: box.code,
        revision: box.revision,
        acknowledgeUnchecked,
      });
      if (result.saved) {
        diagnostic(
          acknowledgeUnchecked ? "box.closed-unchecked" : "box.closed",
          {},
          acknowledgeUnchecked ? "warn" : "info",
        );
        localStorage.removeItem(draftKey());
        box.revision = result.revision ?? box.revision + 1;
        const completedCode = box.code;
        releaseCamera();
        sheet.close();
        box = null;
        await refreshStore();
        toast(`Caixa ${completedCode} finalizada.`);
      }
    } catch (e) {
      showError(e);
      if (e.status === 409) {
        sheet.insertAdjacentHTML(
          "beforeend",
          '<button class="secondary" id="refresh-box">Atualizar conferência</button>',
        );
        sheet.querySelector("#refresh-box").onclick = () => resumeOperation();
      }
    } finally {
      finishProgress();
      busy = false;
      if (complete?.isConnected) complete.disabled = false;
    }
  }
  function countFingerprint(value) {
    return JSON.stringify(
      value.products
        .map((p) => [p.id, !!p.counted, p.previousQuantity ?? null])
        .sort((a, b) => a[0].localeCompare(b[0])),
    );
  }
  async function resumeOperation() {
    if (resuming || !user || !snapshot || document.hidden) return;
    resuming = true;
    diagnostic("app.resume", { offline: !navigator.onLine });
    const status = document.createElement("div");
    status.className = "resume-sync";
    status.setAttribute("role", "status");
    status.innerHTML = '<span class="product-spinner" aria-hidden="true"></span>Sincronizando…';
    (sheet.open ? sheet : document.body).append(status);
    const block = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener("click", block, true);
    document.addEventListener("submit", block, true);
    document.activeElement?.blur();
    const reader = resumeReader,
      kind = readerKind;
    try {
      while (busy) await new Promise((resolve) => setTimeout(resolve, 80));
      if (document.hidden) return;
      if (!navigator.onLine) {
        toast("Sem conexão. Rascunho preservado; sincronização pendente.");
        return;
      }
      await syncCounts();
      if (current) await refreshStore();
      else await refresh();
      if (sheet.open && box && !window.ymSupplyCleaning.active && !mandatoryReport && kind !== "box") {
        const latest = await api(
          "box?" +
            new URLSearchParams({ storeId: current, operationId: box.operationId, code: box.code }),
        );
        const changed =
          countFingerprint(latest) !== countFingerprint(box) ||
          latest.readOnly ||
          latest.revision !== box.revision;
        box = latest;
        if (changed) {
          showProducts();
          toast("Conferência atualizada. Seus rascunhos continuam salvos.");
        } else if (sheet.querySelector("#quantity-form") && quantityContext) {
          const { result, barcode } = quantityContext;
          const validated =
            identifyLocal(
              barcode,
              result.product.id,
              !!result.product.extra,
              crypto.randomUUID(),
            ) ||
            (await api("product", {
              storeId: current,
              operationId: box.operationId,
              code: box.code,
              barcode,
              expectedLine: result.product.id,
              eventId: crypto.randomUUID(),
              ...(catalog ? { catalogId: catalog.id } : {}),
            }));
          if (!validated.ticket && !validated.local)
            throw Error("Leia o produto novamente para continuar.");
          showQuantity(validated, barcode);
        } else if (reader) reader();
      } else if (sheet.open && reader) reader();
    } catch (e) {
      showError(e);
    } finally {
      status.remove();
      document.removeEventListener("click", block, true);
      document.removeEventListener("submit", block, true);
      resuming = false;
    }
  }
  function confirmFinish(store) {
    const eventId = crypto.randomUUID();
    openSheet(
      "Concluir abastecimento da loja",
      `<p>As caixas de <strong>${esc(store.name)}</strong> foram analisadas. ${store.operations.some((o) => o.simulation) ? "Somente o estoque simulado do Logística receberá a quantidade conferida. Nada será enviado ao VM." : "O estoque no VM receberá a quantidade conferida."} As diferenças ficam registradas para análise da gestão no Histórico.</p><div class="sheet-actions"><button id="confirm">Concluir abastecimento de ${esc(store.name)}</button><button id="cancel" class="secondary">Continuar conferência</button></div>`,
    );
    sheet.querySelector("#cancel").onclick = closeSheet;
    sheet.querySelector("#confirm").onclick = async () => {
      if (busy) return;
      busy = true;
      const finishProgress = window.ymPwaProgress.begin("Finalizando abastecimento…");
      for (const b of sheet.querySelectorAll("button")) b.disabled = true;
      try {
        const position = await new Promise((resolve) => {
          if (!navigator.geolocation) return resolve(null);
          navigator.geolocation.getCurrentPosition(
            (p) =>
              resolve({
                latitude: p.coords.latitude,
                longitude: p.coords.longitude,
                accuracy: p.coords.accuracy,
                capturedAt: new Date().toISOString(),
              }),
            () => resolve(null),
            { enableHighAccuracy: true, maximumAge: 0, timeout: 4000 },
          );
        });
        const result = await api("finish", { storeId: store.id, eventId, position });
        sheet.close();
        await refreshStore();
        if (result.status === "done") {
          await window.ymSupplyCleaning.clear().catch(() => {});
          openSheet(
            "Abastecimento concluído",
            `<div class="success"><span>✓</span><p>${store.operations.some((o) => o.simulation) ? "Simulação concluída no Logística. Nenhum estoque alterado no VM." : "Aplicação confirmada no VM."}</p><button id="next">Voltar às lojas</button></div>`,
          );
          sheet.querySelector("#next").onclick = () => {
            sheet.close();
            current = null;
            render();
          };
        } else {
          openSheet(
            "Conferência preservada",
            `<p>${esc(
              result.results
                .filter((r) => r.status !== "done")
                .map((r) => r.message)
                .join(" "),
            )}</p><button id="understood">Entendi</button>`,
          );
          sheet.querySelector("#understood").onclick = () => sheet.close();
        }
      } catch (error) {
        showError(error);
      } finally {
        finishProgress();
        busy = false;
        for (const b of sheet.querySelectorAll("button")) b.disabled = false;
      }
    };
  }
  addEventListener("error", (e) =>
    diagnostic(
      "app.error",
      { message: String(e.message || "Falha no app").slice(0, 1000) },
      "error",
    ),
  );
  addEventListener("unhandledrejection", (e) =>
    diagnostic(
      "app.rejection",
      { message: String(e.reason?.message || "Falha não tratada").slice(0, 1000) },
      "error",
    ),
  );
  setInterval(flushDiagnostics, 60000);
  addEventListener("offline", () => {
    const indicator = sheet.querySelector(".flow-sync");
    if (indicator) indicator.textContent = "Salvo neste aparelho";
    if (!sheet.open) render();
  });
  addEventListener("online", () => {
    void flushDiagnostics();
    const indicator = sheet.querySelector(".flow-sync");
    if (indicator) indicator.textContent = "Conectado";
    if (user && !busy) {
      void flushReports();
      void syncCounts()
        .then(() => {
          if (sheet.open && box && !window.ymSupplyCleaning.active && !quantityContext) showProducts();
        })
        .catch(showError);
      void resumeScanIntent();
    }
    if (!sheet.open && !busy) refresh().catch(showError);
  });
  setInterval(() => {
    if (!document.hidden && !sheet.open && !busy && snapshot)
      refresh().catch((error) => {
        if (error.status === 401 || error.status === 403) login();
      });
  }, 20000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      releaseCamera();
      return;
    }
    void resumeOperation();
  });
  if ("serviceWorker" in navigator)
    navigator.serviceWorker
      .register("sw.js", { scope: "/abastecimento/", updateViaCache: "none" })
      .then((r) => r.update())
      .catch(() => {});
  refresh().catch((error) => {
    login();
    if (error.status !== 401) showError(error);
  });
})();
