import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash2,
  Copy,
  MapPin,
  ImageDown,
  LoaderCircle,
} from "lucide-react";
import {
  listarPlanejamento,
  salvarDiaPlanejamento,
  copiarSemanaPlanejamento,
} from "@/lib/weekly-routes.functions";
import {
  dayDate,
  monday,
  shiftDate,
  weekDays,
  frequencyGroups,
  type RouteType,
  type PlannerData,
  type ServiceType,
  type PlannerMember,
} from "@/lib/weekly-routes-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PlannerMap, exportPlannerImage } from "./weekly-planner-visuals";
import { RouteDepartureReview } from "./route-departure-review";
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
const dateLabel = (d: string) => d.split("-").reverse().join("/");
type EditDay = {
  member: PlannerMember;
  day: number;
  revision: number;
  items: { storeId: string; service: ServiceType }[];
};
export function WeeklyPlanner({ type }: { type: RouteType }) {
  const [week, setWeek] = useState(() => monday(today())),
    [data, setData] = useState<PlannerData | null>(null),
    [layout, setLayout] = useState("responsavel"),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [edit, setEdit] = useState<EditDay | null>(null),
    [search, setSearch] = useState(""),
    [copyMember, setCopyMember] = useState<string | null | undefined>(undefined),
    [mapTarget, setMapTarget] = useState<{ memberId: string; day: number } | null>(null),
    [deleteConfirm, setDeleteConfirm] = useState(false);
  const [expandAll, setExpandAll] = useState<boolean | null>(null),
    [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const request = useRef(0);
  const load = useCallback(
    async (quiet = false) => {
      const id = ++request.current;
      if (!quiet) {
        setLoading(true);
        setError("");
      }
      try {
        const result = await listarPlanejamento({ data: { type, week } });
        if (id === request.current) {
          setData(result);
          setError("");
        }
      } catch (e) {
        if (id === request.current) {
          setError((e as Error).message);
          if (!quiet) setData(null);
        }
      } finally {
        if (id === request.current && !quiet) setLoading(false);
      }
    },
    [type, week],
  );
  useEffect(() => {
    void load();
    return () => {
      request.current++;
    };
  }, [load]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden && !loading && !busy && !edit && copyMember === undefined && !mapTarget)
        void load(true);
    }, 20000);
    return () => clearInterval(timer);
  }, [load, loading, busy, edit, copyMember, mapTarget]);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const frequency = useMemo(() => (data ? frequencyGroups(data) : []), [data]);
  const routeFor = (id: string) => data?.routes.find((r) => r.responsavel_id === id);
  const stopsFor = (id: string, day: number) =>
    routeFor(id)
      ?.stops.filter((s) => s.dia_semana === day)
      .sort((a, b) => a.ordem - b.ordem) || [];
  const storeName = (id: string) =>
    data?.stores.find((s) => s.id === id)?.nome || "Loja não encontrada";
  const publishedFor = (id: string, day: number) =>
    data?.published.find((d) => d.route_id === routeFor(id)?.id && d.dia_semana === day);
  const members = data?.members.filter((m) => m.ativo || !!routeFor(m.id)?.stops.length) || [];
  function startEdit(member: PlannerMember, day: number) {
    setError("");
    setSearch("");
    setEdit({
      member,
      day,
      revision: routeFor(member.id)?.revisao || 0,
      items: stopsFor(member.id, day).map((s) => ({
        storeId: s.store_id,
        service: s.tipo_servico,
      })),
    });
  }
  async function save(items = edit?.items) {
    if (!edit || !items) return;
    await salvarDiaPlanejamento({
      data: {
        type,
        week,
        memberId: edit.member.id,
        day: edit.day,
        revision: edit.revision,
        stops: items,
      },
    });
    setEdit(null);
    setDeleteConfirm(false);
  }
  function move(from: number, to: number) {
    setEdit((old) => {
      if (!old || to < 0 || to >= old.items.length) return old;
      const items = [...old.items];
      const [item] = items.splice(from, 1);
      if (item) items.splice(to, 0, item);
      return { ...old, items };
    });
  }
  const dayCell = (member: PlannerMember, day: number) => {
    const panelKey = `${week}:${layout}:${member.id}:${day}`;
    const stops = stopsFor(member.id, day),
      published = publishedFor(member.id, day),
      locked =
        !!published?.iniciada || stops.some((s) => s.status !== "pendente" || s.hora_checkin);
    return (
      <details
        className="group rounded-lg border bg-background px-3 py-1"
        key={`${member.id}-${day}`}
        open={expanded[panelKey] ?? expandAll ?? stops.length > 0}
        onToggle={(e) => {
          const open = e.currentTarget.open;
          setExpanded((old) =>
            (old[panelKey] ?? expandAll ?? stops.length > 0) === open
              ? old
              : { ...old, [panelKey]: open },
          );
        }}
      >
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 py-1.5 [&::-webkit-details-marker]:hidden">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <strong className="text-sm">
              {layout === "dia" ? member.nome : weekDays.find((d) => d.day === day)?.label}
            </strong>
            <p className="text-xs text-muted-foreground">
              {dateLabel(dayDate(week, day))} · {stops.length} lojas
              {member.placa ? " · " + member.placa : ""}
            </p>
          </div>
          <ChevronDown
            className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mb-2 mt-1 flex justify-end">
          <Button
            size="sm"
            variant="outline"
            disabled={!member.ativo || busy || locked}
            onClick={() => startEdit(member, day)}
            aria-label={`Editar ${member.nome} ${weekDays.find((d) => d.day === day)?.label}`}
          >
            <Plus className="size-3" />
            {stops.length ? "Editar" : "Lojas"}
          </Button>
        </div>
        {published && (
          <p className="mb-2 text-xs text-emerald-700">
            {locked ? "Coleta iniciada · programação bloqueada" : "Dia disponível no PWA Motorista"}
          </p>
        )}
        <ol className="divide-y border-y">
          {stops.map((s, i) => (
            <li key={s.id} className="flex min-h-10 items-center gap-3 px-1 py-2 text-sm">
              <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                {i + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <span className="font-medium">{storeName(s.store_id)}</span>
                <div className="flex shrink-0 flex-wrap items-center gap-3 text-xs">
                  <span
                    className={s.tipo_servico === "visita" ? "text-blue-700" : "text-emerald-700"}
                  >
                    {s.tipo_servico === "visita" ? "Visita" : "Abastecimento"}
                  </span>
                  {s.status !== "pendente" && (
                    <span>{s.status === "concluida" ? "✓ Concluída" : "Em andamento"}</span>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
        {!stops.length && (
          <p className="pb-2 text-xs text-muted-foreground">Sem condomínios programados.</p>
        )}
        {!!stops.length && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setMapTarget({ memberId: member.id, day })}
            >
              <MapPin className="size-3" />
              Mapa
            </Button>
            {type === "caminhao" && published?.sessao_id && (
              <RouteDepartureReview
                sessionId={published.sessao_id}
                label={`${member.nome} · ${dateLabel(dayDate(week, day))}`}
              />
            )}
          </div>
        )}
      </details>
    );
  };
  return (
    <section className="mx-auto w-full max-w-6xl space-y-4">
      <div className="rounded-xl border bg-muted/30 p-3 text-sm">
        Planejamento local para testes. Equipe: <strong>Acessos da Equipe</strong>. Lojas:{" "}
        <strong>Gestão de locais</strong>. Nenhum cadastro ou alteração é enviado ao Youmart Geral.
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Semana anterior"
            disabled={busy}
            onClick={() => setWeek(shiftDate(week, -7))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div className="text-center">
            <h2 className="font-semibold">
              {dateLabel(week)} a {dateLabel(shiftDate(week, 6))}
            </h2>
            {week === monday(today()) && <p className="text-xs text-primary">Semana atual</p>}
          </div>
          <Button
            variant="outline"
            size="icon"
            aria-label="Próxima semana"
            disabled={busy}
            onClick={() => setWeek(shiftDate(week, 7))}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setWeek(monday(today()))}>
            Hoje
          </Button>
          <Button variant="outline" disabled={busy || loading} onClick={() => void load()}>
            Atualizar
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setExpandAll(true);
              setExpanded({});
            }}
          >
            Abrir todos
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setExpandAll(false);
              setExpanded({});
            }}
          >
            Fechar todos
          </Button>
          <Button variant="outline" disabled={busy || loading} onClick={() => setCopyMember(null)}>
            <Copy className="size-4" />
            Copiar semana anterior
          </Button>
          <select
            aria-label="Visualização do planejamento"
            className="rounded-lg border bg-background p-2 text-sm"
            value={layout}
            onChange={(e) => setLayout(e.target.value)}
          >
            <option value="responsavel">Por responsável</option>
            <option value="dia">Por dia</option>
          </select>
        </div>
      </div>
      {error && (
        <p className="rounded-xl bg-destructive/10 p-3 text-destructive" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <div className="flex min-h-40 items-center justify-center gap-3" role="status">
          <LoaderCircle className="size-6 animate-spin" />
          Carregando programação e equipe…
        </div>
      ) : (
        data && (
          <>
            <details className="rounded-2xl border p-4">
              <summary className="cursor-pointer font-semibold">
                Resumo de frequência de lojas na semana
              </summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                {frequency.map((g) => (
                  <details
                    key={g.count}
                    className={`rounded-xl border p-3 ${g.count === 0 ? "bg-amber-50/70 text-amber-950" : "bg-muted/30"}`}
                  >
                    <summary className="cursor-pointer text-sm font-medium">
                      {g.count === 0
                        ? "Sem atendimento"
                        : g.count === 4
                          ? "4 ou mais vezes"
                          : `${g.count} ${g.count === 1 ? "vez" : "vezes"}`}{" "}
                      ({g.stores.length})
                    </summary>
                    <ul className="mt-2 max-h-40 overflow-auto text-xs">
                      {g.stores.map((s) => (
                        <li key={s.id} className="py-1">
                          {s.nome}
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            </details>
            {!members.length && (
              <div className="rounded-2xl border border-dashed p-8 text-center">
                <h3 className="font-semibold">
                  Nenhum {type === "caminhao" ? "motorista" : "repositor"} cadastrado
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Crie o acesso em Acessos da Equipe para começar o planejamento local.
                </p>
              </div>
            )}
            {layout === "responsavel"
              ? members.map((member) => (
                  <section className="rounded-2xl border bg-card p-4" key={member.id}>
                    <div className="mb-4 flex items-center justify-between gap-2">
                      <h3 className="font-semibold">
                        {member.nome}
                        {member.placa ? " · " + member.placa : ""}
                        {!member.ativo ? " · Inativo" : ""}
                      </h3>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!member.ativo || busy}
                        onClick={() => setCopyMember(member.id)}
                      >
                        <Copy className="size-3" />
                        Copiar semana anterior
                      </Button>
                    </div>
                    <div className="space-y-3">{weekDays.map((d) => dayCell(member, d.day))}</div>
                  </section>
                ))
              : weekDays.map((d) => (
                  <section key={d.day} className="rounded-2xl border bg-card p-4">
                    <div className="mb-4 flex items-center justify-between">
                      <h3 className="font-semibold">
                        {d.label} · {dateLabel(dayDate(week, d.day))}
                      </h3>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void exportPlannerImage(data, members, d.day, week, type).catch((e) =>
                            setError(e.message),
                          )
                        }
                      >
                        <ImageDown className="size-3" />
                        Exportar imagem
                      </Button>
                    </div>
                    <div className="space-y-3">
                      {members.map((member) => dayCell(member, d.day))}
                    </div>
                  </section>
                ))}
          </>
        )
      )}
      <Dialog
        open={!!edit}
        onOpenChange={(open) => {
          if (!open && !busy) setEdit(null);
        }}
      >
        <DialogContent className="max-h-[92dvh] max-w-4xl overflow-y-auto">
          <DialogTitle>
            Editar rota · {edit?.member.nome} · {edit && dateLabel(dayDate(week, edit.day))}
          </DialogTitle>
          <DialogDescription>
            Selecione as lojas e defina a ordem.{" "}
            {type === "repositor"
              ? "Escolha Visita ou Abastecimento por parada."
              : "Ao salvar, a rota fica disponível no PWA automaticamente. As separações são vinculadas manualmente."}
          </DialogDescription>
          {edit && (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Input
                    placeholder="Buscar loja ou endereço"
                    aria-label="Buscar loja"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <div className="mt-3 max-h-96 space-y-1 overflow-auto rounded-xl border p-2">
                    {data?.stores
                      .filter(
                        (s) =>
                          !edit.items.some((i) => i.storeId === s.id) &&
                          `${s.nome} ${s.endereco}`
                            .toLocaleLowerCase()
                            .includes(search.toLocaleLowerCase()),
                      )
                      .map((s) => (
                        <button
                          key={s.id}
                          className="w-full rounded-lg p-3 text-left hover:bg-muted"
                          onClick={() =>
                            setEdit(
                              (old) =>
                                old && {
                                  ...old,
                                  items: [
                                    ...old.items,
                                    { storeId: s.id, service: "abastecimento" },
                                  ],
                                },
                            )
                          }
                        >
                          <strong className="text-sm">+ {s.nome}</strong>
                          <p className="text-xs text-muted-foreground">
                            {s.endereco || "Endereço não cadastrado"}
                          </p>
                        </button>
                      ))}
                  </div>
                </div>
                <div>
                  <h3 className="mb-3 font-medium">Ordem das paradas ({edit.items.length})</h3>
                  <ol className="max-h-96 space-y-2 overflow-auto">
                    {edit.items.map((item, i) => (
                      <li
                        key={item.storeId}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", String(i))}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from = Number(e.dataTransfer.getData("text/plain"));
                          if (Number.isInteger(from)) move(from, i);
                        }}
                        className="rounded-xl border p-3"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm">
                            {i + 1}. {storeName(item.storeId)}
                          </span>
                          <div className="ml-auto flex">
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={i === 0}
                              aria-label={`Subir ${storeName(item.storeId)}`}
                              onClick={() => move(i, i - 1)}
                            >
                              <ArrowUp className="size-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={i === edit.items.length - 1}
                              aria-label={`Descer ${storeName(item.storeId)}`}
                              onClick={() => move(i, i + 1)}
                            >
                              <ArrowDown className="size-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Remover ${storeName(item.storeId)}`}
                              onClick={() =>
                                setEdit(
                                  (old) =>
                                    old && {
                                      ...old,
                                      items: old.items.filter((x) => x.storeId !== item.storeId),
                                    },
                                )
                              }
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </div>
                        {type === "repositor" && (
                          <select
                            aria-label={`Serviço em ${storeName(item.storeId)}`}
                            className="mt-2 w-full rounded-lg border bg-background p-2 text-sm"
                            value={item.service}
                            onChange={(e) =>
                              setEdit(
                                (old) =>
                                  old && {
                                    ...old,
                                    items: old.items.map((x) =>
                                      x.storeId === item.storeId
                                        ? { ...x, service: e.target.value as ServiceType }
                                        : x,
                                    ),
                                  },
                              )
                            }
                          >
                            <option value="abastecimento">Abastecimento</option>
                            <option value="visita">Visita</option>
                          </select>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap justify-between gap-3">
                <Button
                  variant="destructive"
                  disabled={busy || !stopsFor(edit.member.id, edit.day).length}
                  onClick={() => setDeleteConfirm(true)}
                >
                  Excluir rota do dia
                </Button>
                <div className="flex gap-2">
                  <Button variant="outline" disabled={busy} onClick={() => setEdit(null)}>
                    Cancelar
                  </Button>
                  <Button disabled={busy} onClick={() => void run(() => save())}>
                    {busy ? "Salvando…" : "Salvar programação"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={copyMember !== undefined || deleteConfirm}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setCopyMember(undefined);
            setDeleteConfirm(false);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>
            {deleteConfirm ? "Excluir programação do dia?" : "Copiar semana anterior?"}
          </DialogTitle>
          <DialogDescription>
            {deleteConfirm
              ? "As lojas deste dia serão removidas. Dias com coleta ou atendimento iniciado ficam protegidos."
              : "A programação será substituída pela semana anterior, com atendimentos pendentes. Dias já iniciados não serão apagados. Os dados anteriores ficam no histórico."}
          </DialogDescription>
          <p>
            {dateLabel(week)} a {dateLabel(shiftDate(week, 6))}
          </p>
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setCopyMember(undefined);
                setDeleteConfirm(false);
              }}
            >
              Cancelar
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (deleteConfirm) await save([]);
                  else {
                    await copiarSemanaPlanejamento({
                      data: { type, week, memberId: copyMember ?? null },
                    });
                    setCopyMember(undefined);
                  }
                })
              }
            >
              Confirmar
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!mapTarget}
        onOpenChange={(open) => {
          if (!open) setMapTarget(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-4xl overflow-auto">
          <DialogTitle>
            Mapa da rota ·{" "}
            {mapTarget && data?.members.find((m) => m.id === mapTarget.memberId)?.nome}
          </DialogTitle>
          <DialogDescription>
            Paradas na ordem cadastrada. Lojas sem coordenadas aparecem somente na lista.
          </DialogDescription>
          {mapTarget && data && (
            <PlannerMap
              stores={stopsFor(mapTarget.memberId, mapTarget.day).map((s) =>
                data.stores.find((l) => l.id === s.store_id)!,
              )}
              truck={type === "caminhao"}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
