export const labels = {
  fora_rota: "Caixa fora da rota",
  avaria: "Avaria",
  divergencia: "Falta, sobra ou produto trocado",
  transferencia: "Transferência de carga",
  entrega_frustrada: "Entrega sem sucesso",
  correcao: "Corrigir uma leitura",
  retorno: "Retorno ao CD",
  outro: "Outra ocorrência",
};
export async function photoData(file) {
  if (!file) return null;
  if (file.size > 15000000 || !file.type.startsWith("image/"))
    throw Error("Selecione uma foto de até 15 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas"),
      scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.75, 0.55, 0.35]) {
      const data = canvas.toDataURL("image/jpeg", quality);
      if (data.length <= 450000) return data;
    }
    throw Error("Foto muito grande. Tire uma foto mais simples ou recorte o detalhe.");
  } finally {
    bitmap.close();
  }
}
export async function reportException(h, { kind = "outro", code = "", operationId = null } = {}) {
  const s = h.view(),
    esc = h.esc;
  const contextual = s.deliveries.find((d) => d.id === operationId);
  if (!code && contextual?.codes.length === 1) code = contextual.codes[0];
  const options = Object.entries(labels)
    .map(([k, v]) => `<option value="${k}" ${kind === k ? "selected" : ""}>${v}</option>`)
    .join("");
  const form = h.sheet(
    "Registrar ocorrência",
    `<label>O que aconteceu?<select name="kind">${options}</select></label><details class="incident-identity" ${operationId ? "" : "open"}><summary>${contextual ? esc(contextual.name) : "Selecionar loja e caixa"}${code ? ` · ${esc(code)}` : ""}</summary><label>Mercadoria<select name="operationId"><option value="">Etiqueta fora da rota / não identificada</option>${s.deliveries.map((d) => `<option value="${esc(d.id)}" ${d.id === operationId ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select></label><label>Código da caixa<input name="code" value="${esc(code)}" maxlength="100" autocapitalize="characters" autocomplete="off"/></label></details><div id="damage-fields"><label>Produto afetado<input name="product" maxlength="200" placeholder="Descreva o produto da caixa"/></label><label>Quantidade afetada<input name="quantity" type="number" inputmode="numeric" min="1" max="100000" step="1"/></label><label>Foto da avaria<input name="photo" type="file" accept="image/*" capture="environment"/></label></div><label id="correction-fields">Leitura a corrigir<select name="correction"><option value="load">Coleta no CD</option><option value="unload">Descarga na loja</option></select></label><label>Motivo<textarea name="reason" minlength="5" maxlength="1000" required placeholder="O que aconteceu? Qual ajuda você precisa?"></textarea></label><p class="muted">O relato fica salvo neste aparelho até ser enviado. Estoque e entrega não são alterados por este registro.</p>`,
    "Salvar ocorrência",
  );
  const dialog = document.querySelector("#workflow"),
    kindField = dialog.querySelector('[name="kind"]');
  const update = () => {
    const damage = kindField.value === "avaria";
    dialog.querySelector("#damage-fields").hidden = !damage;
    for (const name of ["product", "quantity", "photo"])
      dialog.querySelector(`[name="${name}"]`).required = damage;
    dialog.querySelector("#correction-fields").hidden = kindField.value !== "correcao";
    dialog.querySelector('[name="operationId"]').required = kindField.value !== "fora_rota";
    dialog.querySelector('[name="code"]').required = [
      "avaria",
      "correcao",
      "retorno",
      "fora_rota",
    ].includes(kindField.value);
    const identity = dialog.querySelector(".incident-identity");
    if ([...identity.querySelectorAll("[required]")].some((field) => !field.value))
      identity.open = true;
  };
  kindField.onchange = update;
  update();
  // Prepare and validate while the form is open; an error never discards entered fields.
  const nativeSubmit = dialog.querySelector("form").onsubmit;
  let photo = null,
    position = null;
  dialog.querySelector("form").onsubmit = async (event) => {
    event.preventDefault();
    const submittingForm = event.currentTarget;
    submittingForm.inert = true;
    const button = dialog.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const type = kindField.value;
      if (type === "avaria")
        photo = await photoData(dialog.querySelector('[name="photo"]').files[0]);
      else photo = null;
      position = await new Promise((resolve) => {
        if (!navigator.geolocation) return resolve(null);
        navigator.geolocation.getCurrentPosition(
          (p) =>
            resolve({
              latitude: p.coords.latitude,
              longitude: p.coords.longitude,
              accuracy: p.coords.accuracy,
            }),
          () => resolve(null),
          { maximumAge: 0, timeout: 5000 },
        );
      });
      const chosen = dialog.querySelector('[name="operationId"]').value;
      const box = dialog.querySelector('[name="code"]').value.trim().toUpperCase();
      if (chosen && box && !s.deliveries.find((d) => d.id === chosen)?.codes.includes(box))
        throw Error("A etiqueta não pertence à mercadoria selecionada.");
      if (!dialog.open || dialog.querySelector("form") !== submittingForm) return;
      nativeSubmit(event);
    } catch (e) {
      dialog.querySelector(".form-error").textContent = e.message;
    } finally {
      submittingForm.inert = false;
      button.disabled = false;
    }
  };
  const answer = await form;
  if (!answer) return;
  const type = String(answer.get("kind"));
  const incident = {
    eventId: crypto.randomUUID(),
    date: s.date,
    operationId: String(answer.get("operationId")) || null,
    kind: type,
    code: String(answer.get("code")).trim().toUpperCase(),
    reason: String(answer.get("reason")).trim(),
    product: type === "avaria" ? String(answer.get("product")) : "",
    quantity: type === "avaria" ? Number(answer.get("quantity")) : 0,
    photo,
    correction: type === "correcao" ? String(answer.get("correction")) : null,
    occurredAt: new Date().toISOString(),
    position: position
      ? { latitude: position.latitude, longitude: position.longitude, accuracy: position.accuracy }
      : null,
  };
  await h.enqueue(
    "incident",
    { id: incident.operationId },
    { eventId: incident.eventId, incident },
  );
  await h.sync();
  if (!h.pending()) await h.refresh();
  h.info(
    "Ocorrência salva",
    h.pending()
      ? "Registro preservado no aparelho; aguarda conexão para envio."
      : "A gestão recebeu o relato.",
  );
}
export function renderExceptions(s, h) {
  const esc = h.esc,
    extras = s.exceptions || {},
    occurrences = extras.occurrences || [];
  const departed = s.deliveries.some((d) => d.load?.saiu_em) || extras.summary?.trajeto_iniciado;
  const finished = !!extras.summary?.encerramento;
  const section = document.createElement("section");
  if (
    occurrences.some((r) => r.tipo === "avaria" && ["aberta", "em_tratamento"].includes(r.status))
  ) {
    h.app.querySelectorAll('[data-act="depart"]').forEach((button) => (button.disabled = true));
    const dock = h.app.querySelector(".action-dock button");
    if (dock?.textContent.includes("Finalizar coleta")) dock.disabled = true;
  }
  section.className = "collection-manifest exception-panel";
  section.hidden = true;
  if (departed && !finished) {
    const report = document.createElement("button");
    report.className = "secondary";
    report.dataset.routeReport = "";
    report.dataset.report = "";
    report.textContent = "Registrar ocorrência";
    report.onclick = () => h.run(() => reportException(h));
    h.app.querySelector("header .row").append(report);
  }
  for (const d of s.deliveries) {
    const returns = occurrences
      .filter(
        (r) =>
          r.operacao_id === d.id &&
          r.dados?.tratamento === "retorno_cd" &&
          ["autorizada", "resolvida"].includes(r.status),
      )
      .map((r) => r.caixa);
    const finish = h.app.querySelector(`[data-act="deliver"][data-id="${d.id}"]`);
    if (
      finish &&
      d.load?.entregues.length &&
      d.load.coletadas.every((code) => d.load.entregues.includes(code) || returns.includes(code))
    )
      finish.disabled = false;
    const card = [...h.app.querySelectorAll(".wrap > section.card")].find((el) =>
      el.querySelector(`[data-id="${d.id}"]`),
    );
    if (card && departed && !d.load?.entregue_em) {
      if (returns.length) {
        const instruction = document.createElement("p");
        instruction.className = "offline-label";
        instruction.textContent =
          "Retorno ao CD: " + returns.join(", ") + ". Mantenha as caixas no caminhão.";
        card.append(instruction);
      }
      const button = document.createElement("button");
      button.className = "secondary";
      button.textContent = "Registrar ocorrência nesta loja";
      button.onclick = () => h.run(() => reportException(h, { operationId: d.id }));
      const options = document.createElement("details");
      options.className = "driver-options store-options";
      options.innerHTML =
        '<summary aria-label="Mais opções da loja">⋮</summary><div class="driver-options-list"></div>';
      options.querySelector("div").append(button);
      button.addEventListener("click", () => {
        options.open = false;
      });
      card.prepend(options);
    }
  }
  for (const r of extras.incoming || []) {
    section.hidden = false;
    const row = document.createElement("div");
    row.className = "departure-status";
    const total = r.dados?.caixas_transferencia?.length || 0,
      received = r.dados?.recebidas?.length || 0;
    row.innerHTML = `<strong>Transferência autorizada</strong><p>Confira todas as caixas: ${received}/${total}. A responsabilidade muda após a última leitura.</p><button>Conferir caixas recebidas</button>`;
    row.querySelector("button").onclick = () => h.startTransfer(r);
    section.append(row);
  }
  if (extras.summary) {
    const summary = extras.summary,
      closure = summary.encerramento;
    const canClose = Number.isInteger(summary.lojas_pendentes) && summary.lojas_pendentes === 0;
    const div = document.createElement("div");
    div.className = "departure-status";
    div.innerHTML = `<strong>${closure ? (closure.status === "concluida" ? "Rota concluída" : "Rota encerrada com pendências") : "Resumo da rota"}</strong><p>${Number(summary.caixas_pendentes)} caixas sem destino resolvido · ${Number(summary.entregas_pendentes)} entregas pendentes · ${Number(summary.ocorrencias_abertas)} ocorrências abertas${summary.coleta_pendente ? " · Coleta incompleta" : ""}</p>${!closure ? '<button class="secondary">Encerrar rota</button>' : `<p>${esc(closure.motivo)}</p>${closure.status === "pendencias" ? '<button class="secondary">Revisar encerramento</button>' : ""}`}`;
    if (!canClose) {
      div.querySelector("button")?.remove();
      const hint = document.createElement("p");
      hint.className = "muted";
      hint.textContent =
        "Finalize todas as lojas por entrega ou ocorrência de entrega sem sucesso para encerrar a rota.";
      div.append(hint);
    }
    div.querySelector("button")?.setAttribute("data-close-route", "");
    div.querySelector("button")?.addEventListener("click", () =>
      h.run(async () => {
        if (h.pending())
          return h.info("Registros aguardando envio", "Sincronize antes de encerrar a rota.");
        const pending =
          summary.caixas_pendentes > 0 ||
          summary.entregas_pendentes > 0 ||
          summary.ocorrencias_abertas > 0 ||
          summary.coleta_pendente;
        const answer = await h.sheet(
          pending ? "Encerrar com pendências" : "Concluir rota",
          `<p>${div.querySelector("p").textContent}</p>${pending ? '<label>Motivo e encaminhamento<textarea name="reason" required minlength="5" maxlength="1000"></textarea></label><p>As ocorrências e a responsabilidade pelas caixas continuam abertas para acompanhamento da gestão.</p>' : "<p>Todas as caixas e entregas foram resolvidas.</p>"}`,
          pending ? "Registrar encerramento" : "Concluir rota",
        );
        if (!answer) return;
        await h.api("close-route", {
          date: s.date,
          reason: String(answer.get("reason") || "Rota concluída sem pendências"),
        });
        await h.refresh();
      }),
    );
    section.append(div);
  }
  h.app.querySelector(".wrap > footer")?.before(section);
}
