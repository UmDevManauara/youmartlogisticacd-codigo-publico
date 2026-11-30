import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Search, X } from "lucide-react";
import type { DemandDraft } from "./demand-batch";
import { allocationProducts, allocationFree, adjustAllocation } from "./demand-redistribution";
export default function ProductRedistribution({
  drafts,
  onClose,
  onApply,
}: {
  drafts: DemandDraft[];
  onClose: () => void;
  onApply: (baseline: DemandDraft[], next: DemandDraft[]) => void;
}) {
  const [baseline] = useState(drafts),
    [working, setWorking] = useState(drafts),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState(""),
    [error, setError] = useState("");
  const ref = useRef<HTMLElement>(null);
  const products = allocationProducts(working),
    current = products.find((p) => p.key === selected);
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const visible = products.filter((p) =>
    normalize(`${p.name} ${p.productId} ${p.centerId}`).includes(normalize(search)),
  );
  const dirty = working.some((d) =>
    Object.keys(d.quantities).some(
      (id) =>
        !Object.is(
          d.quantities[Number(id)],
          baseline.find((b) => b.key === d.key)?.quantities[Number(id)],
        ),
    ),
  );
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLInputElement>("input")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
      if (e.key === "Tab") {
        const nodes = [
          ...ref.current!.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled)",
          ),
        ].filter((n) => n.offsetParent !== null);
        const first = nodes[0],
          last = nodes.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          e.stopImmediatePropagation();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          e.stopImmediatePropagation();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div className="vm-add-overlay">
      <section
        ref={ref}
        className="vm-add-dialog vm-redistribution-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Redistribuir produto entre lojas"
      >
        <header>
          <div>
            <h3>Redistribuir produto</h3>
            <p>Retire de uma loja para liberar unidades para outra.</p>
          </div>
          <button aria-label="Fechar redistribuição" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="vm-add-content vm-redistribution-content">
          <label className="vm-redistribution-search">
            <Search size={16} />
            <input
              aria-label="Buscar produto para redistribuir"
              placeholder="Buscar produto por nome ou código"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div
            className="vm-redistribution-products"
            role="group"
            aria-label="Selecionar produto para redistribuir"
          >
            {visible.map((p) => (
              <button
                key={p.key}
                aria-pressed={selected === p.key}
                onClick={() => setSelected(p.key)}
              >
                <span>
                  {p.name}
                  <small>
                    #{p.productId} · CD {p.centerId}
                  </small>
                </span>
                {p.lowStock && <small className="vm-redistribution-low">Estoque disputado</small>}
              </button>
            ))}
            {!visible.length && <p>Nenhum produto encontrado nesta lista.</p>}
          </div>
          {current && (
            <section
              className="vm-redistribution-allocation"
              aria-label={`Distribuição de ${current.name}`}
            >
              <div className="vm-redistribution-balance">
                <strong>{current.name}</strong>
                <span>
                  CD: <b>{current.available ?? "Indisponível"}</b> · Distribuído:{" "}
                  <b>{current.rows.reduce((n, r) => n + r.quantity, 0)}</b> · Livre:{" "}
                  <b>{allocationFree(current)}</b>
                </span>
              </div>
              {(!current.valid || current.available == null) && (
                <p role="alert">
                  Corrija as quantidades ou atualize o saldo do CD antes de redistribuir este
                  produto.
                </p>
              )}
              <div className="vm-redistribution-table">
                <table>
                  <thead>
                    <tr>
                      <th>Loja</th>
                      <th>PAR</th>
                      <th>Saldo na loja</th>
                      <th>Vai receber</th>
                      <th>Ajustar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.rows
                      .filter((r) => r.cap > 0 || r.quantity > 0)
                      .map((r) => (
                        <tr key={`${r.draftKey}:${r.lineId}`}>
                          <td>
                            <strong>{r.store}</strong>
                            <small>
                              {r.category} · Pedido{" "}
                              {baseline.findIndex((d) => d.key === r.draftKey) + 1}
                              {!r.editable ? " · Protegido" : ""}
                            </small>
                            {r.step > 1 && <small>Pack: {r.step} un.</small>}
                          </td>
                          <td>{r.par}</td>
                          <td>
                            <span className={r.balance <= 0 ? "vm-redistribution-zero" : ""}>
                              {r.balance}
                            </span>
                          </td>
                          <td>
                            <b>{r.quantity}</b> un.
                          </td>
                          <td>
                            <div className="vm-redistribution-stepper">
                              <button
                                aria-label={`Retirar de ${r.store} — pedido ${baseline.findIndex((d) => d.key === r.draftKey) + 1} — item ${r.lineId}`}
                                disabled={
                                  !r.editable ||
                                  !current.valid ||
                                  current.available == null ||
                                  r.quantity < r.step
                                }
                                onClick={() =>
                                  setWorking((old) =>
                                    adjustAllocation(old, current.key, r.draftKey, r.lineId, -1),
                                  )
                                }
                              >
                                <Minus size={15} />
                              </button>
                              <button
                                aria-label={`Adicionar para ${r.store} — pedido ${baseline.findIndex((d) => d.key === r.draftKey) + 1} — item ${r.lineId}`}
                                disabled={
                                  !r.editable ||
                                  !current.valid ||
                                  current.available == null ||
                                  r.quantity + r.step > r.cap ||
                                  allocationFree(current) < r.step
                                }
                                onClick={() =>
                                  setWorking((old) =>
                                    adjustAllocation(old, current.key, r.draftKey, r.lineId, 1),
                                  )
                                }
                              >
                                <Plus size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {error && (
            <p role="alert" className="cd-error">
              {error}
            </p>
          )}
        </div>
        <footer>
          <button onClick={onClose}>Cancelar</button>
          <button
            className="vm-composer-primary"
            disabled={!dirty}
            onClick={() => {
              try {
                onApply(baseline, working);
                onClose();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Aplicar distribuição
          </button>
        </footer>
      </section>
    </div>
  );
}
