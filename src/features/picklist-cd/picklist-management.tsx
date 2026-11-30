import { useState } from "react";
import { renderBoxLabel } from "../../../shared/box-label";
import { ArrowRight, ArrowUpRight, Box as BoxIcon, Check, CheckCheck, ChevronLeft, ClipboardList, Clock3, MapPin, Moon, Plus, Printer, RotateCcw, ScanLine, Search, ShieldCheck, Sun, Truck, Users, Warehouse, AlertCircle, X, History } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { initialPicklists, initialBoxes, initialIssues, owners, boxLabels, type Picklist, type Box, type BoxStatus } from "@/components/picklist/mock-data";
import "@/components/picklist/picklist.css";

type Tab = "mercadorias" | "transporte" | "repositores";
type Modal = { type: "setup" } | { type: "pick"; id: string } | { type: "box"; id: string } | { type: "label"; id: string } | { type: "release" } | { type: "issues" } | { type: "history" } | null;
type Column = { id: string; title: string; subtitle: string; tone: string; icon: typeof BoxIcon; statuses?: BoxStatus[] };
const config: Record<Tab, Column[]> = {
  mercadorias: [
    { id: "waiting", title: "Aguardando montagem", subtitle: "Picklists escolhidas para o CD", tone: "gray", icon: ClipboardList },
    { id: "building", title: "Em montagem", subtitle: "Produtos sendo encaixotados", tone: "purple", icon: Users },
    { id: "depot", title: "Caixas prontas", subtitle: "Aguardando coleta ou já coletadas", tone: "green", icon: Warehouse, statuses: ["fechada", "coletada", "transito", "entregue", "conferindo", "conferida"] },
  ],
  transporte: [
    { id: "depot", title: "Disponíveis para coleta", subtitle: "As mesmas caixas do depósito", tone: "green", icon: Warehouse, statuses: ["fechada"] },
    { id: "truck", title: "No caminhão", subtitle: "Aguardando saída ou em trânsito", tone: "gray", icon: Truck, statuses: ["coletada", "transito"] },
    { id: "delivered", title: "Loja", subtitle: "Entrega registrada pelo motorista", tone: "green", icon: MapPin, statuses: ["entregue", "conferindo", "conferida"] },
  ],
  repositores: [
    { id: "truck", title: "No caminhão", subtitle: "Ainda com o motorista", tone: "gray", icon: Truck, statuses: ["coletada", "transito"] },
    { id: "store", title: "Loja", subtitle: "Aguardando, em checagem ou concluído", tone: "green", icon: Users, statuses: ["entregue", "conferindo", "conferida"] },
  ],
};
const units = (b: Box) => Object.values(b.items).reduce((s, q) => s + q, 0);
const expected = (p: Picklist) => p.products.reduce((s, i) => s + i.quantity, 0);
const initials = (s: string) => s.split(" ").slice(0, 2).map(n => n[0]).join("");
const time = () => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Manaus" }).format(new Date());

export default function PicklistManagementPage() {
  const [tab, setTab] = useState<Tab>("mercadorias");
  const [dark, setDark] = useState(false);
  const [picks, setPicks] = useState(() => structuredClone(initialPicklists));
  const [boxes, setBoxes] = useState(() => structuredClone(initialBoxes));
  const [issues, setIssues] = useState(() => structuredClone(initialIssues));
  const [route, setRoute] = useState("Todas as rotas");
  const [date, setDate] = useState("2026-10-13");
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [step, setStep] = useState(0);
  const [setupRoute, setSetupRoute] = useState("Rota A");
  const [chosen, setChosen] = useState<string[]>([]);
  const [assigned, setAssigned] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [followup, setFollowup] = useState("Próxima rota");
  const [releases, setReleases] = useState<Record<string, string>>({});
  const [resolution, setResolution] = useState<Record<string, string>>({});
  const [events, setEvents] = useState([{ title: "Caixa fechada no CD", detail: "CX-004 · Bruno Lima", at: "09:26" }, { title: "Coleta registrada", detail: "CX-003 · Vitória · Rota B", at: "09:20" }]);
  const [dragging, setDragging] = useState<string | null>(null);
  const routes = [...new Set(picks.map(p => p.route))];
  const matches = (p: Picklist) => (route === "Todas as rotas" || p.route === route) && `${p.store} ${p.id} ${p.owner}`.toLowerCase().includes(query.toLowerCase());
  const visible = picks.filter(matches);
  const packed = (p: Picklist, productId?: string, except?: string) => boxes.filter(b => b.pickId === p.id && b.id !== except).reduce((s, b) => s + (productId ? b.items[productId] || 0 : units(b)), 0);
  const log = (title: string, detail: string) => setEvents(es => [{ title, detail, at: time() }, ...es]);
  const open = (m: NonNullable<Modal>) => {
    setReason(""); setFollowup("Próxima rota");
    if (m.type === "setup") { setStep(0); setChosen([]); setAssigned({}); setSetupRoute(route === "Todas as rotas" ? "Rota A" : route); }
    setModal(m);
  };
  const moveBox = (id: string, status: BoxStatus) => {
    setBoxes(bs => bs.map(b => b.id === id ? { ...b, status } : b));
    log(status === "coletada" ? "Coleta simulada" : status === "transito" ? "Trajeto iniciado" : status === "entregue" ? "Entrega simulada" : status === "conferindo" ? "Lacre lido pelo repositor" : "Conferência concluída", `${id} · ${boxLabels[status]}`);
    toast.success("Movimentação simulada no quadro");
  };
  const reset = () => { setPicks(structuredClone(initialPicklists)); setBoxes(structuredClone(initialBoxes)); setIssues(structuredClone(initialIssues)); setReleases({}); setEvents([]); setModal(null); toast.info("Quadro restaurado"); };
  const selectedPick = modal && "id" in modal ? picks.find(p => p.id === (modal.type === "pick" ? modal.id : boxes.find(b => b.id === modal.id)?.pickId)) : undefined;
  const selectedBox = modal && "id" in modal && modal.type !== "pick" ? boxes.find(b => b.id === modal.id) : undefined;
  const depotCount = boxes.filter(b => b.status === "fechada" && visible.some(p => p.id === b.pickId)).length;
  const truckCount = boxes.filter(b => ["coletada", "transito"].includes(b.status) && visible.some(p => p.id === b.pickId)).length;
  const unclosed = visible.filter(p => ["disponivel", "separacao"].includes(p.status));
  const releaseKey = `${date}:${route}`;
  const openIssues = issues.filter(i => !i.resolved);

  function card(p: Picklist, col: Column) {
    const bs = boxes.filter(b => b.pickId === p.id && (!col.statuses || col.statuses.includes(b.status)));
    const all = boxes.filter(b => b.pickId === p.id);
    const partial = col.statuses && all.some(b => !col.statuses!.includes(b.status));
    const isBuilding = col.id === "building"; const isWaiting = col.id === "waiting";
    const amount = packed(p); const progress = Math.round(amount / expected(p) * 100);
    const person = tab === "repositores" ? p.repositor : tab === "transporte" ? p.driver : p.owner;
    const action = isWaiting ? { label: "Iniciar", title: "Atribuir responsável e iniciar montagem", run: () => { setSetupRoute(p.route); setChosen([p.id]); setAssigned({ [p.id]: p.owner || owners[0] }); setStep(2); setModal({ type: "setup" }); } }
      : isBuilding ? { label: "Montagem", title: "Acompanhar montagem", run: () => open({ type: "pick", id: p.id }) }
      : tab === "transporte" && col.id === "depot" ? { label: "Coletar 1", title: "Simular coleta de 1 caixa", run: () => bs[0] && moveBox(bs[0].id, "coletada") }
      : tab === "transporte" && col.id === "truck" && bs.some(b => b.status === "coletada") ? { label: "Iniciar trajeto", title: "Simular início do trajeto", run: () => { const ids = boxes.filter(b => b.status === "coletada" && picks.some(x => x.id === b.pickId && x.route === p.route)).map(b => b.id); setBoxes(xs => xs.map(b => ids.includes(b.id) ? { ...b, status: "transito" } : b)); log("Trajeto iniciado", `${p.route} · ${p.driver}`); } }
      : tab === "transporte" && col.id === "truck" ? { label: "Entregar 1", title: "Simular entrega de 1 caixa", run: () => bs[0] && moveBox(bs[0].id, "entregue") }
      : tab === "repositores" && col.id === "store" && bs.some(b => b.status === "entregue") ? { label: "Ler lacre", title: "Simular leitura do lacre", run: () => moveBox(bs.find(b => b.status === "entregue")!.id, "conferindo") }
      : tab === "repositores" && col.id === "store" && bs.some(b => b.status === "conferindo") ? { label: "Conferir", title: "Simular conferência", run: () => moveBox(bs.find(b => b.status === "conferindo")!.id, "conferida") } : null;
    const bands = new Map<string, { label: string; tone: string; count: number }>();
    for (const b of col.statuses ? bs : []) {
      const mismatch = issues.some(i => i.boxId === b.id && !i.resolved);
      const state = tab === "mercadorias" ? (b.status === "fechada" ? { label: "Aguardando coleta", tone: "yellow" } : { label: "Coletado", tone: "green" })
        : col.id === "truck" ? (b.status === "coletada" ? { label: "Aguardando início do trajeto", tone: "orange" } : { label: "Em trânsito", tone: "gray" })
        : tab === "transporte" ? { label: "Entregue", tone: "green" }
        : b.status === "entregue" ? { label: "Aguardando repositor", tone: "yellow" }
        : b.status === "conferindo" ? { label: "Fazendo checagem", tone: "gray" }
        : mismatch ? { label: "Contagem não bateu", tone: "purple" } : { label: "Concluído", tone: "green" };
      const prior = bands.get(state.label); bands.set(state.label, { ...state, count: (prior?.count || 0) + 1 });
    }
    return <article className={`flow-card flow-card-${col.tone}`} key={`${p.id}-${col.id}`} draggable={isWaiting} onDragStart={e => { e.dataTransfer.setData("text/plain", p.id); setDragging(p.id); }} onDragEnd={() => setDragging(null)}>
      {bands.size > 0 && <div className="flow-card-bands">{[...bands.values()].map(band => <div className={`flow-state-band flow-state-${band.tone}`} key={band.label}><i />{band.label}{bands.size > 1 && <span>{band.count} {band.count === 1 ? "caixa" : "caixas"}</span>}{band.tone === "purple" && <button aria-label={`Analisar divergência ${p.id}`} onClick={() => open({ type: "issues" })}><ArrowUpRight size={12} /></button>}</div>)}</div>}
      <div className="flow-card-meta"><span>{p.id}</span><span className="flow-route-tag">{p.route}</span></div>
      <button className="flow-store-name" onClick={() => open({ type: "pick", id: p.id })}>{p.store}<ArrowUpRight size={14} /></button>
      <div className="flow-card-numbers">{!col.statuses ? <button onClick={() => open({ type: "pick", id: p.id })}><ClipboardList size={12} /><span><b>{p.products.length}</b> produtos · <b>{expected(p)}</b> un.</span></button> : <button onClick={() => open({ type: "pick", id: p.id })}><BoxIcon size={13} /><b>{bs.length} {bs.length === 1 ? "caixa" : "caixas"}</b><span>· {bs.reduce((s, b) => s + units(b), 0)} un.</span></button>}{partial && <span className="flow-partial">Parcial</span>}{isBuilding && <span className="flow-card-percentage" title={`${amount} de ${expected(p)} unidades encaixotadas`}>{progress}%</span>}</div>
      {isBuilding && <div className="flow-progress" aria-label={`${progress}% encaixotado`}><i style={{ width: `${progress}%` }} /></div>}
      <div className="flow-card-footer"><span className="flow-person"><i>{initials(person || "Sem responsável")}</i>{person || "Sem responsável"}</span>{action && <button className="flow-card-action" aria-label={action.title} title={action.title} onClick={action.run}>{action.label}<ArrowRight size={12} /></button>}</div>
    </article>;
  }

  return <div className={`pl-workspace flow-workspace ${dark ? "pl-dark" : ""}`}>
    <div className="flow-demo-bar"><span><i />Mockup visual <span>· dados de demonstração</span></span><button onClick={reset}><RotateCcw size={12} />Restaurar</button></div>
    <header className="flow-header"><div><span className="flow-eyebrow">YOUMART / CENTRO DE DISTRIBUIÇÃO</span><h1>Uma caixa. Todo o caminho<span>.</span></h1><p>Organize a montagem, acompanhe a entrega e feche o ciclo na loja.</p></div><div className="flow-header-actions"><button aria-label="Ver histórico" onClick={() => open({ type: "history" })}><History size={18} /></button><button aria-label={dark ? "Tema claro" : "Tema escuro"} onClick={() => setDark(!dark)}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button><button className="flow-button flow-primary" onClick={() => open({ type: "setup" })}><Plus size={16} />Organizar montagem</button></div></header>
    <nav className="flow-main-tabs" aria-label="Etapas da operação">{([{ id: "mercadorias", title: "Picklists de mercadorias", icon: ClipboardList }, { id: "transporte", title: "Transporte", icon: Truck }, { id: "repositores", title: "Repositores", icon: Users }] as const).map((t, i) => <button className={tab === t.id ? "active" : ""} key={t.id} onClick={() => setTab(t.id)}><span className="flow-tab-step">0{i + 1}</span><t.icon size={16} />{t.title}{i < 2 && <ArrowRight size={13} className="flow-tab-arrow" />}</button>)}</nav>
    <div className="flow-toolbar"><div className="flow-filter-route"><Truck size={15} /><select value={route} aria-label="Rota do quadro" onChange={e => setRoute(e.target.value)}><option>Todas as rotas</option>{routes.map(r => <option key={r}>{r}</option>)}</select></div><input className="flow-date" type="date" aria-label="Data da operação demonstrativa" value={date} onChange={e => { setDate(e.target.value); toast.info("Data de planejamento alterada; os cartões continuam sendo dados fictícios."); }} /><div className="flow-search"><Search size={15} /><input aria-label="Buscar condomínio" placeholder="Buscar condomínio…" value={query} onChange={e => setQuery(e.target.value)} />{query && <button aria-label="Limpar busca" onClick={() => setQuery("")}><X size={13} /></button>}</div><button className="flow-issues-button" onClick={() => open({ type: "issues" })}><AlertCircle size={15} />Divergências<span>{openIssues.length}</span></button></div>
    <div className="flow-board-context"><span><i />{visible.length} condomínios nesta visualização <span>·</span> {depotCount} caixas no depósito <span>·</span> {truckCount} no caminhão</span><span>{tab === "mercadorias" ? "Arraste uma picklist para atribuir a montagem" : tab === "transporte" ? "Volumes movimentados pela leitura do motorista" : "A leitura do lacre inicia a conferência"}</span></div>
    <div className={`flow-board ${tab === "repositores" ? "flow-board-two" : ""}`}>
      {config[tab].map((col, idx) => {
        const ps = visible.filter(p => col.id === "waiting" ? p.status === "disponivel" : col.id === "building" ? p.status === "separacao" : boxes.some(b => b.pickId === p.id && col.statuses?.includes(b.status)));
        const count = col.statuses ? boxes.filter(b => ps.some(p => p.id === b.pickId) && col.statuses!.includes(b.status)).length : ps.length;
        return <section className={`flow-column flow-column-${col.tone} ${dragging && col.id === "building" ? "flow-drop-ready" : ""}`} key={col.id} aria-label={col.title} onDragOver={e => { if (tab === "mercadorias" && col.id === "building") e.preventDefault(); }} onDrop={e => { if (tab !== "mercadorias" || col.id !== "building") return; e.preventDefault(); const p = picks.find(p => p.id === e.dataTransfer.getData("text/plain")); if (!p || p.status !== "disponivel") return; setSetupRoute(p.route); setChosen([p.id]); setAssigned({ [p.id]: p.owner || owners[0] }); setStep(2); setModal({ type: "setup" }); setDragging(null); }}>
          <header className="flow-column-heading"><span className="flow-column-icon"><col.icon size={18} /></span><div><h2>{col.title}<span>{count}</span></h2><p>{col.subtitle}</p></div>{idx < config[tab].length - 1 && <ArrowRight size={15} className="flow-column-arrow" />}</header>
          <div className="flow-column-body">{ps.map(p => card(p, col))}{!ps.length && <div className="flow-column-empty"><col.icon size={29} strokeWidth={1.1} /><strong>{col.id === "checking" ? "Pronto para conferir" : "Tudo em ordem por aqui"}</strong><p>{col.id === "checking" ? "As caixas aparecem quando o repositor lê o lacre na loja." : "Os próximos cartões aparecerão nesta etapa."}</p></div>}</div>
          <footer className="flow-column-footer">{ps.length} condomínio(s){col.statuses && ` · ${count} caixa(s)`}</footer>
        </section>;
      })}
    </div>
    <footer className="flow-board-footer"><span><ShieldCheck size={13} />O código acompanha a caixa em todas as etapas. Entregas parciais mantêm os volumes separados.</span>{tab === "transporte" && <button className="flow-button" disabled={route === "Todas as rotas" || !!releases[releaseKey]} onClick={() => open({ type: "release" })}>{releases[releaseKey] ? "Saída autorizada" : "Analisar saída da rota"}<ArrowRight size={14} /></button>}</footer>
    {tab === "transporte" && route === "Todas as rotas" && <p className="flow-helper">Selecione uma rota para analisar e autorizar sua saída.</p>}
    <Dialog open={!!modal} onOpenChange={v => !v && setModal(null)}><DialogContent className={`pl-workspace flow-dialog ${dark ? "pl-dark" : ""}`}>
      {modal?.type === "setup" && <><DialogHeader><DialogTitle>Organizar montagem</DialogTitle><DialogDescription>Escolha o caminho e distribua o trabalho no CD.</DialogDescription></DialogHeader><div className="flow-wizard-steps">{["Rota", "Picklists", "Responsáveis"].map((s, i) => <div className={i <= step ? "active" : ""} key={s}><span>{i < step ? <Check size={12} /> : i + 1}</span>{s}</div>)}</div>
        {step === 0 && <><label className="flow-field">Rota de coleta<select aria-label="Rota de coleta" value={setupRoute} onChange={e => { setSetupRoute(e.target.value); setChosen([]); }}>{routes.map(r => <option key={r}>{r}</option>)}</select></label><div className="flow-wizard-note"><Truck size={25} /><div><strong>{picks.find(p => p.route === setupRoute)?.driver}</strong><p>{picks.filter(p => p.route === setupRoute && p.status === "disponivel").length} picklists disponíveis para montagem nesta rota.</p></div></div></>}
        {step === 1 && <div className="flow-selection-list">{picks.filter(p => p.route === setupRoute && p.status === "disponivel").map(p => <label key={p.id}><input type="checkbox" checked={chosen.includes(p.id)} onChange={e => { setChosen(xs => e.target.checked ? [...xs, p.id] : xs.filter(x => x !== p.id)); setAssigned(a => ({ ...a, [p.id]: a[p.id] || owners[0] })); }} /><div><strong>{p.store}</strong><small>{p.id} · {p.products.length} produtos · {expected(p)} unidades</small></div></label>)}{!picks.some(p => p.route === setupRoute && p.status === "disponivel") && <div className="flow-simple-empty">Nenhuma picklist disponível nesta rota. A montagem das listas existentes já foi iniciada.</div>}</div>}
        {step === 2 && <div className="flow-assignment-list">{chosen.map(id => { const p = picks.find(p => p.id === id)!; return <label className="flow-field" key={id}><span>{p.store}<small>{p.id} · Repositor responsável pela montagem</small></span><select aria-label={`Responsável ${p.id}`} value={assigned[id] || owners[0]} onChange={e => setAssigned(a => ({ ...a, [id]: e.target.value }))}>{owners.map(o => <option key={o}>{o}</option>)}</select></label>; })}<div className="flow-soft-note"><ShieldCheck size={16} />O repositor monta as caixas pelo PWA, fecha e etiqueta cada volume e abre o próximo até concluir esta picklist. A gestão acompanha.</div></div>}
        <div className="flow-modal-footer"><button className="flow-button" onClick={() => step ? setStep(s => s - 1) : setModal(null)}>{step ? <ChevronLeft size={14} /> : null}{step ? "Voltar" : "Cancelar"}</button><button className="flow-button flow-primary" disabled={(step === 1 || step === 2) && !chosen.length} onClick={() => { if (step < 2) { setStep(s => s + 1); return; } setPicks(ps => ps.map(p => chosen.includes(p.id) && p.status === "disponivel" ? { ...p, owner: assigned[p.id] || owners[0], status: "separacao" } : p)); log("Montagem organizada", `${setupRoute} · ${chosen.length} picklist(s) atribuída(s)`); setRoute(setupRoute); setTab("mercadorias"); setModal(null); toast.success("Picklists movidas para Em montagem"); }}>{step === 2 ? "Iniciar montagem" : "Continuar"}<ArrowRight size={14} /></button></div>
      </>}
      {modal?.type === "pick" && selectedPick && <><DialogHeader><DialogTitle>{selectedPick.store}</DialogTitle><DialogDescription>{selectedPick.id} · {selectedPick.route} · {selectedPick.neighborhood}</DialogDescription></DialogHeader>
        <div className="flow-detail-people"><span><Users size={14} />{selectedPick.owner || "Sem responsável"}</span><span><Truck size={14} />{selectedPick.driver}</span><span><ScanLine size={14} />{selectedPick.repositor}</span></div>
        <div className="flow-modal-section"><h3>Extrato de produtos<span>{selectedPick.products.length} produtos · {expected(selectedPick)} unidades</span></h3><div className="flow-table-wrap"><table className="flow-table"><thead><tr><th>Produto</th><th>Previsto</th><th>Em caixas</th><th>Restante</th></tr></thead><tbody>{selectedPick.products.map(i => <tr key={i.id}><td><strong>{i.name}</strong><small>{i.category}</small></td><td>{i.quantity}</td><td>{packed(selectedPick, i.id)}</td><td><span className={i.quantity - packed(selectedPick, i.id) ? "flow-quantity-left" : "flow-quantity-done"}>{i.quantity - packed(selectedPick, i.id) || <Check size={14} />}</span></td></tr>)}</tbody></table></div></div>
        <div className="flow-modal-section"><h3>Caixas desta picklist<span>{boxes.filter(b => b.pickId === selectedPick.id).length} volumes</span></h3><div className="flow-box-list">{boxes.filter(b => b.pickId === selectedPick.id).map(b => <div key={b.id}><BoxIcon size={17} /><button onClick={() => open({ type: "box", id: b.id })}>{b.status === "aberta" ? "Caixa em montagem" : b.id}<ArrowUpRight size={12} /></button><span>{units(b)} unidades</span><span className={`flow-box-status flow-box-status-${b.status}`}>{boxLabels[b.status]}</span>{b.status !== "aberta" && <button aria-label={`Etiqueta ${b.id}`} onClick={() => open({ type: "label", id: b.id })}><Printer size={15} /></button>}</div>)}</div>{!boxes.some(b => b.pickId === selectedPick.id) && <p className="flow-simple-empty">Aguardando o repositor criar a primeira caixa no PWA.</p>}</div><div className="flow-soft-note"><ShieldCheck size={15} />O repositor cria e fecha cada caixa no PWA. O código é gerado no fechamento. Aqui a gestão consulta o conteúdo e acompanha o andamento.</div>
      </>}
      {modal?.type === "box" && selectedBox && selectedPick && <><DialogHeader><DialogTitle>{selectedBox.status === "aberta" ? "Caixa em montagem" : selectedBox.id}<span className="flow-modal-title-status">{boxLabels[selectedBox.status]}</span></DialogTitle><DialogDescription>{selectedPick.store} · {selectedPick.id}</DialogDescription></DialogHeader>
        <div className="flow-table-wrap"><table className="flow-table"><thead><tr><th>Produto</th><th>Nesta caixa</th></tr></thead><tbody>{selectedPick.products.filter(i => selectedBox.items[i.id]).map(i => <tr key={i.id}><td><strong>{i.name}</strong><small>{i.category}</small></td><td>{selectedBox.items[i.id]}</td></tr>)}</tbody></table></div>
        <div className="flow-soft-note"><ShieldCheck size={16} />{selectedBox.status === "aberta" ? "Conteúdo em preparação pelo repositor no PWA. O código e a etiqueta serão gerados quando ele fechar a caixa." : "Conteúdo fechado pelo repositor. O código da caixa permanece o mesmo durante todo o percurso."}</div><div className="flow-modal-footer"><button className="flow-button" onClick={() => setModal({ type: "pick", id: selectedPick.id })}>Voltar ao condomínio</button>{selectedBox.status !== "aberta" && <button className="flow-button flow-primary" onClick={() => open({ type: "label", id: selectedBox.id })}><Printer size={15} />Ver etiqueta</button>}</div>
      </>}
      {modal?.type === "label" && selectedBox && selectedPick && <><DialogHeader><DialogTitle>Etiqueta da caixa</DialogTitle><DialogDescription>{selectedBox.id} · Prévia ilustrativa</DialogDescription></DialogHeader><img style={{width:"100%",aspectRatio:"2 / 1",imageRendering:"pixelated"}} src={"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(renderBoxLabel(selectedPick.store,selectedBox.id).svg)} alt={`Etiqueta demonstrativa ${selectedBox.id}`} /><div className="flow-soft-note"><Printer size={16} />Prévia visual. Nenhum comando é enviado à impressora.</div><button className="flow-button flow-primary" onClick={() => { log("Impressão simulada", selectedBox.id); toast.info("Etiqueta demonstrativa; impressão ainda não conectada."); }}>Simular impressão<Printer size={15} /></button></>}
      {modal?.type === "release" && <><DialogHeader><DialogTitle>Autorizar saída · {route}</DialogTitle><DialogDescription>Analise as caixas e as lojas pendentes antes da saída.</DialogDescription></DialogHeader><div className="flow-release-summary"><AlertCircle size={21} /><div><strong>{depotCount} caixa(s) aguardando coleta</strong><p>{unclosed.length} picklist(s) com montagem ainda pendente.</p></div></div><div className="flow-release-list">{visible.filter(p => unclosed.some(x => x.id === p.id) || boxes.some(b => b.pickId === p.id && b.status === "fechada")).map(p => <div key={p.id}><strong>{p.store}</strong><small>{boxes.filter(b => b.pickId === p.id && b.status === "fechada").map(b => b.id).join(", ") || "Montagem pendente"}</small></div>)}</div><label className="flow-field">Motivo da decisão<textarea value={reason} onChange={e => setReason(e.target.value)} placeholder="Descreva o motivo da liberação…" /></label><label className="flow-field">Destino das pendências<select value={followup} onChange={e => setFollowup(e.target.value)}><option>Próxima rota</option><option>Coleta complementar hoje</option><option>Sem pendências</option></select></label><div className="flow-soft-note"><ShieldCheck size={16} />Liberar a saída não marca as caixas faltantes como coletadas.</div><div className="flow-modal-footer"><button className="flow-button" onClick={() => setModal(null)}>Aguardar</button><button className="flow-button flow-primary" disabled={reason.trim().length < 5} onClick={() => { setReleases(r => ({ ...r, [releaseKey]: `${reason.trim()} · ${followup}` })); log("Saída autorizada pelo gestor", `${route} · ${reason.trim()} · ${followup}`); setModal(null); }}>Autorizar saída<ShieldCheck size={15} /></button></div></>}
      {modal?.type === "issues" && <><DialogHeader><DialogTitle>Divergências dos repositores</DialogTitle><DialogDescription>Relatos da loja e decisões da gestão.</DialogDescription></DialogHeader><div className="flow-issue-list">{issues.map(i => <article key={i.id}><div><span>{i.id} · {i.boxId}</span><strong>{i.resolved ? "Resolvida" : i.type}</strong></div><h3>{picks.find(p => p.id === i.pickId)?.store}</h3><p>{i.product} · Esperado {i.expected}, recebido {i.received}</p><blockquote>{i.note}</blockquote><small>{i.author} · {i.time}</small>{i.resolved ? <p className="flow-resolution"><CheckCheck size={14} />{i.resolution}</p> : <><textarea aria-label={`Tratativa ${i.id}`} placeholder="Tratativa do gestor…" value={resolution[i.id] || ""} onChange={e => setResolution(r => ({ ...r, [i.id]: e.target.value }))} /><button className="flow-button" disabled={(resolution[i.id] || "").trim().length < 5} onClick={() => { setIssues(xs => xs.map(x => x.id === i.id ? { ...x, resolved: true, resolution: (resolution[i.id] || "").trim() } : x)); log("Divergência resolvida", `${i.id} · ${(resolution[i.id] || "").trim()}`); }}>Concluir tratativa<Check size={14} /></button></>}</article>)}</div></>}
      {modal?.type === "history" && <><DialogHeader><DialogTitle>Histórico da operação</DialogTitle><DialogDescription>Movimentações e decisões deste quadro demonstrativo.</DialogDescription></DialogHeader><div className="flow-history">{events.map((e, i) => <div key={i}><time>{e.at}</time><i /><div><strong>{e.title}</strong><p>{e.detail}</p></div></div>)}{!events.length && <p className="flow-simple-empty">As próximas ações aparecerão aqui.</p>}</div></>}
    </DialogContent></Dialog>
  </div>;
}
