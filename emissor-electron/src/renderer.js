const $ = (id) => document.getElementById(id);
let current = null;
function label(item) {
  if (item.preview)
    return `<img class="label-artwork" src="${item.preview}" alt="Etiqueta da caixa"><div class="metadata"><span>Modelo ${item.size} (largura × altura)</span><span>${new Date(item.at).toLocaleString("pt-BR")}</span></div>`;
  return `<div class="paper"><div class="copy"><strong>Youmart CD</strong><b>Caixa</b><h3>${item.code}</h3><h4>${item.units} ${item.units === 1 ? "unidade" : "unidades"}</h4><span>Escanear caixa</span></div><img src="${item.qr}" alt="QR Code ${item.code}"></div><div class="metadata"><strong>${item.store || "Youmart CD"}</strong><span>Modelo ${item.size} (largura × altura)</span><span>${new Date(item.at).toLocaleString("pt-BR")}</span></div>`;
}
function select(item, node) {
  document.querySelectorAll(".history-item").forEach((x) => x.classList.remove("selected"));
  node?.classList.add("selected");
  $("preview").className = "preview";
  $("preview").innerHTML = label(item);
  current = item.id;
}
function render(state) {
  $("connection").textContent = state.connection;
  if ($("printer").options.length && state.printer) $("printer").value = state.printer;
  $("connection").className = `status ${state.active ? "online" : "waiting"}`;
  $("pair-code").textContent = state.code;
  $("pair-code").hidden = state.active;
  $("new-code").hidden = state.active;
  $("setup-title").textContent = state.active ? "Emissor cadastrado" : "Vincule este emissor";
  $("setup-copy").textContent = state.active
    ? "Este computador está autorizado a receber etiquetas."
    : "Digite o código abaixo em Gestão → Emissores.";
  $("count").textContent =
    `${state.history.length} etiqueta${state.history.length === 1 ? "" : "s"}`;
  const list = $("items");
  list.innerHTML = "";
  if (!state.history.length)
    list.innerHTML = '<div class="empty-list">Nenhuma etiqueta emitida neste computador.</div>';
  state.history.forEach((item) => {
    const node = document.createElement("button");
    node.className = `history-item ${current === item.id ? "selected" : ""}`;
    node.innerHTML = `<span><b>${item.code}</b><small>${new Date(item.at).toLocaleString("pt-BR")}</small></span><span><em class="${item.status.toLowerCase()}">${item.status}</em><small>${item.size}</small></span>`;
    node.onclick = () => select(item, node);
    list.append(node);
  });
  if (current) {
    const item = state.history.find((x) => x.id === current);
    if (item) $("preview").innerHTML = label(item);
  }
}
async function printers(selected) {
  const values = await window.emissor.printers();
  const selectEl = $("printer");
  selectEl.innerHTML = '<option value="">Selecione a impressora</option>';
  values.forEach((p) => {
    const o = document.createElement("option");
    o.value = p.Name;
    o.textContent = `${p.Name} · ${p.PortName}`;
    o.selected = p.Name === selected;
    selectEl.append(o);
  });
}
window.emissor.state().then((state) => {
  render(state);
  printers(state.printer);
});
window.emissor.onState(render);
$("printer").onchange = (e) => window.emissor.selectPrinter(e.target.value);
$("new-code").onclick = () => window.emissor.regenerateCode().then(render);
