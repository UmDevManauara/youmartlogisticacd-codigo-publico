import { Check, ChevronRight, Package, Plus, Tag } from "lucide-react";
import type { Pick } from "./domain";
export default function StoreBoxes({
  pick,
  pending,
  needsBox,
  busy,
  onCreate,
  onSelect,
  onLabel,
  onContents,
}: {
  pick: Pick;
  pending: number;
  needsBox: boolean;
  busy: boolean;
  onCreate: () => void;
  onSelect: () => void;
  onLabel: (id: string) => void;
  onContents: (id: string) => void;
}) {
  const open = pick.boxes?.some((b) => b.status === "open");
  const unitsRemaining = pick.products.reduce(
    (total, p) =>
      total +
      (!pick.entries[p.id] || pick.entries[p.id].confirmed === false
        ? Math.max(0, p.requested - (pick.entries[p.id]?.quantity || 0))
        : 0),
    0,
  );
  return (
    <section className="store-boxes" aria-label="Caixas da loja">
      <div className="boxes-caption">
        <span>Caixas</span>
        <span role="status">
          Produtos <b>{pending}</b> · {unitsRemaining}{" "}
          {unitsRemaining === 1 ? "unidade" : "unidades"}
        </span>
      </div>
      <div className="store-box-list">
        {pick.boxes
          ?.filter((b) => b.kind !== "beverage")
          .map((b) => {
            const units = Object.values(b.items).reduce((n, q) => n + q, 0);
            return (
              <div key={b.id} className={`store-box-row ${b.status}`}>
                <button
                  className="store-box-select"
                  disabled={busy}
                  onClick={() => (b.status === "open" ? onSelect() : onContents(b.id))}
                  aria-label={`${b.status === "open" ? "Continuar" : "Ver conteúdo da"} caixa ${b.number}`}
                >
                  <Package size={24} />
                  <span>
                    <strong>Caixa {String(b.number).padStart(2, "0")}</strong>
                    <small>
                      {b.code} · {units} un.{b.provisional ? " · Provisória" : ""}
                    </small>
                    <span className="box-state">
                      {b.status === "open" ? (
                        "Aberta"
                      ) : (
                        <>
                          <Check size={13} />
                          Fechada
                        </>
                      )}
                    </span>
                  </span>
                  <ChevronRight size={18} />
                </button>
                <button
                  className="box-label-action"
                  disabled={busy || b.status !== "closed"}
                  title={
                    b.status === "closed" ? "Ver etiqueta" : "Feche a caixa para gerar a etiqueta"
                  }
                  aria-label={`Ver etiqueta da caixa ${b.number}`}
                  onClick={() => onLabel(b.id)}
                >
                  <Tag size={22} />
                </button>
              </div>
            );
          })}
      </div>
      {pick.boxes
        ?.filter((b) => b.kind === "beverage")
        .map((b) => (
          <div key={b.id} className="store-box-row closed">
            <Check size={20} />
            <span>
              <strong>{b.productName}</strong>
              <small>
                Fardos soltos · {Object.values(b.items).reduce((n, q) => n + q, 0)} un. separadas
              </small>
            </span>
          </div>
        ))}
      {needsBox && !open && (
        <button className="primary wide" disabled={busy} onClick={onCreate}>
          <Plus size={18} />
          Criar caixa
        </button>
      )}
    </section>
  );
}
