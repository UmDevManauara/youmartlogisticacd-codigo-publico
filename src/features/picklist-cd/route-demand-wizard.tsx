import { useEffect, useRef, useState } from "react";
import { X, ArrowLeft, Truck, Store, Plus, PackageSearch } from "lucide-react";
import {
  rotasParaPedidos,
  publicarDiaPlanejamento,
  incluirLojaPedido,
} from "@/lib/weekly-routes.functions";
import type { PicklistRouteOption } from "@/lib/weekly-routes-contract";
import type { DemandDraft } from "./demand-batch";
import type { DemandOptions } from "./vm-demand-composer";
export type ExistingDemand = { id: number; locationId: number; categoryId: number; status: string };
const frozen = (d: DemandDraft) =>
  ["searching", "sending", "created", "uncertain"].includes(d.state);
export function RouteDemandWizard({
  options,
  drafts,
  existing,
  onClose,
  onCommit,
}: {
  options: DemandOptions | undefined;
  drafts: DemandDraft[];
  existing: ExistingDemand[];
  onClose: () => void;
  onCommit: (drafts: DemandDraft[], removeKeys: string[]) => void;
}) {
  const [method, setMethod] = useState<"route" | "isolated" | "products" | null>(null),
    [step, setStep] = useState(0),
    [specificDate, setSpecificDate] = useState(() =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date()),
    ),
    [dateMode, setDateMode] = useState<"next" | "today" | "specific">("next"),
    [routes, setRoutes] = useState<PicklistRouteOption[]>([]),
    [routeKey, setRouteKey] = useState(""),
    [locationId, setLocationId] = useState(0),
    [choices, setChoices] = useState<Record<number, string>>({}),
    [categoryIds, setCategoryIds] = useState<number[]>([]),
    [overrides, setOverrides] = useState<Record<number, number[]>>({}),
    [mode, setMode] = useState<"par" | "custom">("par"),
    [includeStore, setIncludeStore] = useState(false),
    [additional, setAdditional] = useState<Record<string, boolean>>({}),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const content = useRef<HTMLElement>(null);
  const [version, setVersion] = useState(0);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
  const requestedDate = dateMode === "specific" ? specificDate : today;
  const route = routes.find((r) => r.key === routeKey);
  const date = route?.date || requestedDate;
  const locations = [
    ...new Map(
      options?.installations.map((i) => [i.locationId, { id: i.locationId, name: i.name }]),
    ).values(),
  ];
  const selectedStore = locations.find((l) => l.id === locationId);
  const outside =
    method !== "route" && route && locationId && !route.stores.some((s) => s.id === locationId);
  const stores = method === "route" ? route?.stores || [] : selectedStore ? [selectedStore] : [];
  const prior = (id: number) =>
    drafts.filter(
      (d) =>
        d.locationId === id &&
        d.transportDate === date &&
        (d.routeSessionId === route?.sessionId ||
          (!route?.sessionId && d.routeName === route?.name)),
    );
  const categoryFor = (id: number) => overrides[id] || categoryIds;
  useEffect(() => {
    let stopped = false;
    if (!requestedDate) {
      setRoutes([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    void rotasParaPedidos({ data: { date: requestedDate, mode: dateMode } })
      .then((rows) => {
        if (!stopped) setRoutes(rows);
      })
      .catch((e) => {
        if (!stopped) {
          setRoutes([]);
          setError(e.message);
        }
      })
      .finally(() => {
        if (!stopped) setLoading(false);
      });
    return () => {
      stopped = true;
    };
  }, [requestedDate, dateMode, version]);
  function resetRoute() {
    setLoading(true);
    setRouteKey("");
    setRoutes([]);
    setChoices({});
    setAdditional({});
    setOverrides({});
    setIncludeStore(false);
    setStep(1);
  }
  useEffect(() => {
    content.current?.querySelector<HTMLElement>("button")?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.stopImmediatePropagation();
        onClose();
      }
      if (e.key === "Tab") {
        const nodes = [
          ...content.current!.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled),select:not(:disabled)",
          ),
        ].filter((n) => n.offsetParent !== null);
        const first = nodes[0],
          last = nodes.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [onClose, busy]);
  const selected = stores.filter((s) => choices[s.id] !== "skip" && choices[s.id] !== "keep");
  const conflicts = selected.flatMap((s) =>
    categoryFor(s.id).flatMap((categoryId) => {
      const matches = existing.filter(
        (e) =>
          e.locationId === s.id &&
          e.categoryId === categoryId &&
          ["pending", "in_separation", "separated"].includes(e.status),
      );
      return matches.length
        ? [
            {
              key: `${s.id}:${categoryId}`,
              store: s.name,
              category: options?.categories.find((c) => c.id === categoryId)?.name,
              matches,
            },
          ]
        : [];
    }),
  );
  const duplicateUnchosen = stores.some((s) => prior(s.id).length && !choices[s.id]);
  const missing = stores.filter((s) => !locations.some((l) => l.id === s.id));
  function next() {
    setError("");
    if (!route) return;
    setOverrides((old) => ({
      ...Object.fromEntries(
        stores
          .filter(
            (s) => choices[s.id] === "replace" && prior(s.id).some((d) => d.source === "isolated"),
          )
          .map((s) => [s.id, [...new Set(prior(s.id).map((d) => d.categoryId))]]),
      ),
      ...old,
    }));
    setStep(2);
  }
  async function finish() {
    if (!route || busy || !selected.length) return;
    setBusy(true);
    setError("");
    try {
      if (selected.some((s) => !categoryFor(s.id).length))
        throw Error("Escolha as categorias de todas as lojas selecionadas.");
      if (selected.some((s) => !locations.some((l) => l.id === s.id)))
        throw Error("Há loja sem instalação VM. Desmarque-a explicitamente ou revise o cadastro.");
      if (conflicts.some((c) => !additional[c.key]))
        throw Error(
          "Já há picklist aberta no VM para loja/categoria selecionada. Confirme a criação de um pedido adicional; a existente será preservada.",
        );
      const removeKeys = selected
        .filter((s) => choices[s.id] === "replace")
        .flatMap((s) => prior(s.id).map((d) => d.key));
      if (drafts.some((d) => removeKeys.includes(d.key) && frozen(d)))
        throw Error(
          "Pedido já enviado, criado ou com resultado pendente não pode ser substituído. Adicione outro pedido.",
        );
      if (
        drafts.length -
          removeKeys.length +
          selected.reduce((n, s) => n + categoryFor(s.id).length, 0) >
        50
      )
        throw Error("Prepare até 50 picklists por lote.");
      let sessionId = route.sessionId;
      if (outside && includeStore) {
        const added = await incluirLojaPedido({
          data: { planRouteId: route.planRouteId, sessionId: route.sessionId, date, locationId },
        });
        sessionId = added.sessionId;
      } else if (!sessionId && route.planRouteId)
        sessionId = (
          await publicarDiaPlanejamento({ data: { routeId: route.planRouteId, day: route.day } })
        ).sessionId;
      if (!sessionId) throw Error("Não foi possível preparar a rota.");
      const added: DemandDraft[] = selected.flatMap((s) =>
        categoryFor(s.id).map((categoryId) => ({
          key: crypto.randomUUID(),
          locationId: s.id,
          locationName: s.name,
          categoryId,
          categoryName: options!.categories.find((c) => c.id === categoryId)!.name,
          mode,
          quantities: {},
          requestId: crypto.randomUUID(),
          state: "queued" as const,
          source: method === "route" ? ("route" as const) : ("isolated" as const),
          routeSessionId: sessionId!,
          routeName: route.name,
          transportDate: date,
          allowAdditional: !!additional[`${s.id}:${categoryId}`] || choices[s.id] === "additional",
        })),
      );
      onCommit(added, removeKeys);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="vm-add-overlay">
      <section
        ref={content}
        className="vm-add-dialog vm-route-wizard"
        role="dialog"
        aria-modal="true"
        aria-label="Adicionar pedidos de picklist"
      >
        <header>
          <Plus size={20} />
          <div>
            <h3>Adicionar pedidos de picklist</h3>
            <p>
              {step === 0
                ? "Como deseja preparar os pedidos?"
                : step === 1
                  ? "Escolha a rota, o dia e as lojas."
                  : "Escolha as categorias antes de carregar os produtos."}
            </p>
          </div>
          <button aria-label="Fechar adicionar pedidos" disabled={busy} onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="vm-add-content" inert={busy}>
          {step === 0 ? (
            <div className="vm-route-methods">
              <button
                onClick={() => {
                  setMethod("route");
                  setMode("par");
                  setStep(1);
                }}
              >
                <Truck />
                <strong>Gerar picklists de uma rota</strong>
                <small>Trazer as lojas programadas para o caminhão.</small>
              </button>
              <button
                onClick={() => {
                  setMethod("isolated");
                  setMode("par");
                  setStep(1);
                }}
              >
                <Store />
                <strong>Adicionar picklist isoladamente a uma rota</strong>
                <small>Selecionar uma loja e preservar sua configuração individual.</small>
              </button>
              <button
                onClick={() => {
                  setMethod("products");
                  setMode("custom");
                  setStep(1);
                }}
              >
                <PackageSearch />
                <strong>Escolher produtos específicos</strong>
                <small>
                  Escolher a loja e montar o pedido com os produtos e quantidades desejados.
                </small>
              </button>
            </div>
          ) : (
            <>
              <div
                className={`vm-route-fields ${dateMode === "specific" ? "vm-route-fields-specific" : ""}`}
              >
                <label>
                  Quando transportar
                  <select
                    aria-label="Quando transportar"
                    value={dateMode}
                    disabled={busy}
                    onChange={(e) => {
                      setDateMode(e.target.value as typeof dateMode);
                      resetRoute();
                    }}
                  >
                    <option value="next">Próxima data disponível</option>
                    <option value="today">Hoje</option>
                    <option value="specific">Dia específico</option>
                  </select>
                </label>
                {dateMode === "specific" && (
                  <label>
                    Data de transporte
                    <input
                      aria-label="Data de transporte"
                      type="date"
                      value={specificDate}
                      onChange={(e) => {
                        setSpecificDate(e.target.value);
                        resetRoute();
                      }}
                      disabled={busy}
                    />
                  </label>
                )}
                <label>
                  Rota do caminhão
                  <select
                    aria-label="Rota do caminhão"
                    value={routeKey}
                    disabled={loading || busy}
                    onChange={(e) => {
                      setRouteKey(e.target.value);
                      setChoices({});
                      setAdditional({});
                      setOverrides({});
                      setIncludeStore(false);
                      setStep(1);
                    }}
                  >
                    <option value="">{loading ? "Carregando rotas…" : "Selecione"}</option>
                    {routes.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.name.replace(/ · \d{2}\/\d{2}$/, "")} ·{" "}
                        {r.date.split("-").reverse().join("/")} · {r.driverName}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  disabled={busy || loading}
                  onClick={() => {
                    resetRoute();
                    setVersion((v) => v + 1);
                  }}
                >
                  Atualizar rotas
                </button>
              </div>
              {!loading && !routes.length && (
                <p className="vm-batch-soft">
                  {dateMode === "next"
                    ? "Nenhuma próxima rota disponível a partir de hoje."
                    : "Nenhuma rota disponível para este dia."}{" "}
                  Cadastre o planejamento em Gestão de Rotas.
                </p>
              )}
              {method !== "route" && route && (
                <label>
                  Loja
                  <select
                    aria-label="Loja do pedido"
                    value={locationId || ""}
                    onChange={(e) => {
                      setLocationId(Number(e.target.value));
                      setChoices({});
                      setStep(1);
                    }}
                    disabled={busy}
                  >
                    <option value="">Selecione</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {outside && (
                <label className="vm-route-warning">
                  <input
                    type="checkbox"
                    checked={includeStore}
                    onChange={(e) => setIncludeStore(e.target.checked)}
                  />
                  Esta loja está fora da rota. Incluir explicitamente no planejamento antes de
                  adicionar o pedido.
                </label>
              )}
              {step === 1 && !!stores.length && (
                <div className="vm-route-store-list">
                  {stores.map((s) => {
                    const previous = prior(s.id),
                      immutable = previous.some(frozen),
                      unavailable = !locations.some((l) => l.id === s.id);
                    return (
                      <div key={s.id}>
                        <strong>{s.name}</strong>
                        {unavailable ? (
                          <>
                            <small>Sem instalação VM disponível para esta loja.</small>
                            <label>
                              <input
                                type="checkbox"
                                checked={choices[s.id] === "skip"}
                                onChange={(e) =>
                                  setChoices((old) => ({
                                    ...old,
                                    [s.id]: e.target.checked ? "skip" : "",
                                  }))
                                }
                              />
                              Não gerar pedido para esta loja
                            </label>
                          </>
                        ) : previous.length ? (
                          <>
                            <small>
                              {previous.length} pedido(s) já preparados para esta loja e rota.
                              Categorias isoladas serão preservadas.
                            </small>
                            <select
                              aria-label={`Pedido repetido de ${s.name}`}
                              value={choices[s.id] || ""}
                              onChange={(e) =>
                                setChoices((old) => ({ ...old, [s.id]: e.target.value }))
                              }
                            >
                              <option value="">Como tratar a repetição?</option>
                              <option value="keep">Manter somente os pedidos existentes</option>
                              <option value="replace" disabled={immutable}>
                                Substituir pedidos em preparação
                                {immutable ? " — há pedido protegido no VM" : ""}
                              </option>
                              <option value="additional">
                                Adicionar outro pedido da mesma loja
                              </option>
                            </select>
                          </>
                        ) : (
                          <label>
                            <input
                              type="checkbox"
                              checked={choices[s.id] !== "skip"}
                              onChange={(e) =>
                                setChoices((old) => ({
                                  ...old,
                                  [s.id]: e.target.checked ? "include" : "skip",
                                }))
                              }
                            />
                            Gerar pedido
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {step === 2 && (
                <>
                  {method === "products" ? (
                    <p className="vm-batch-soft">
                      Pedido personalizado: após carregar a categoria, escolha os produtos e as
                      quantidades. Nenhum produto será selecionado automaticamente.
                    </p>
                  ) : (
                    <fieldset>
                      <legend>Como montar as picklists?</legend>
                      <label>
                        <input
                          type="radio"
                          checked={mode === "par"}
                          onChange={() => setMode("par")}
                        />
                        Sugeridas pelo PAR
                      </label>
                      <label>
                        <input
                          type="radio"
                          checked={mode === "custom"}
                          onChange={() => setMode("custom")}
                        />
                        Personalizadas: selecionar produtos após carregar
                      </label>
                    </fieldset>
                  )}
                  <fieldset>
                    <legend>
                      {selected.length === 1
                        ? `Categorias para ${selected[0]!.name}`
                        : "Categorias gerais para as lojas"}
                    </legend>
                    {selected.length > 1 && (
                      <p className="vm-category-help">Aplicadas às lojas sem personalização.</p>
                    )}
                    <div className="vm-route-categories">
                      {options?.categories.map((c) => (
                        <label key={c.id}>
                          <input
                            type="checkbox"
                            checked={(selected.length === 1
                              ? categoryFor(selected[0]!.id)
                              : categoryIds
                            ).includes(c.id)}
                            onChange={(e) => {
                              const toggle = (ids: number[]) =>
                                e.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id);
                              if (selected.length === 1) {
                                const id = selected[0]!.id;
                                setOverrides((old) => ({ ...old, [id]: toggle(categoryFor(id)) }));
                              } else setCategoryIds(toggle);
                            }}
                          />
                          {c.name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {selected.length > 1 && (
                    <div className="vm-route-store-list vm-category-stores">
                      {selected.map((s) => (
                        <details key={s.id}>
                          <summary aria-label={`Personalizar categorias de ${s.name}`}>
                            <span>
                              <strong>{s.name}</strong>
                              <small>
                                {categoryFor(s.id)
                                  .map((id) => options?.categories.find((c) => c.id === id)?.name)
                                  .join(" · ") || "Selecione as categorias gerais"}
                              </small>
                            </span>
                            <span className="vm-category-action">
                              {overrides[s.id] ? "Personalizado · Editar" : "Personalizar"}
                            </span>
                          </summary>
                          <div className="vm-route-categories vm-category-editor">
                            {options?.categories.map((c) => (
                              <label key={c.id}>
                                <input
                                  type="checkbox"
                                  checked={categoryFor(s.id).includes(c.id)}
                                  onChange={(e) => {
                                    const current = categoryFor(s.id);
                                    setOverrides((old) => ({
                                      ...old,
                                      [s.id]: e.target.checked
                                        ? [...current, c.id]
                                        : current.filter((id) => id !== c.id),
                                    }));
                                  }}
                                />
                                {c.name}
                              </label>
                            ))}
                          </div>
                          {overrides[s.id] && (
                            <button
                              className="vm-category-reset"
                              onClick={() =>
                                setOverrides((old) => {
                                  const next = { ...old };
                                  delete next[s.id];
                                  return next;
                                })
                              }
                            >
                              Usar categorias gerais
                            </button>
                          )}
                        </details>
                      ))}
                    </div>
                  )}
                  {!!conflicts.length && (
                    <section
                      className="vm-category-conflicts"
                      aria-label="Pedidos já abertos no VM"
                    >
                      <strong>Já existem pedidos abertos no VM</strong>
                      <p>
                        Confirme somente os pedidos adicionais que deseja preparar. Os existentes
                        serão preservados.
                      </p>
                      {conflicts.map((c) => (
                        <label key={c.key}>
                          <input
                            type="checkbox"
                            checked={!!additional[c.key]}
                            onChange={(e) =>
                              setAdditional((old) => ({ ...old, [c.key]: e.target.checked }))
                            }
                          />
                          <span>
                            Adicionar outro pedido de {c.store} · {c.category}
                            <small>Existente: {c.matches.map((e) => `#${e.id}`).join(", ")}</small>
                          </span>
                        </label>
                      ))}
                    </section>
                  )}
                </>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="vm-batch-message">
              {error}
            </p>
          )}
        </div>
        <footer>
          <span>
            {step === 2
              ? `${selected.length} loja(s) · ${selected.reduce((n, s) => n + categoryFor(s.id).length, 0)} pedido(s) para preparar`
              : "Nenhuma picklist é criada nesta configuração."}
          </span>
          {step > 0 && (
            <button disabled={busy} onClick={() => setStep(step - 1)}>
              <ArrowLeft size={14} />
              Voltar
            </button>
          )}
          {step === 1 && (
            <button
              className="vm-composer-primary"
              disabled={
                !route ||
                !stores.length ||
                duplicateUnchosen ||
                !selected.length ||
                (!!outside && !includeStore) ||
                missing.some((s) => choices[s.id] !== "skip")
              }
              onClick={next}
            >
              Escolher categorias
            </button>
          )}
          {step === 2 && (
            <button
              className="vm-composer-primary"
              disabled={
                busy ||
                !selected.length ||
                selected.some((s) => !categoryFor(s.id).length) ||
                conflicts.some((c) => !additional[c.key])
              }
              onClick={() => void finish()}
            >
              {busy
                ? "Preparando rota…"
                : method === "products"
                  ? "Escolher produtos"
                  : "Adicionar pedidos à lista"}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
