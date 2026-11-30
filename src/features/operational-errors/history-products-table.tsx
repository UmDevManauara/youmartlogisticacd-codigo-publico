import type { StoreDetail } from "@/lib/logistics-history";

export function HistoryProductsTable({ items = [] }: { items: StoreDetail["items"] }) {
  if (!items.length)
    return <p className="text-sm text-muted-foreground">Nenhum produto registrado em caixas.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {["Caixa", "Produto", "Enviado", "Conferido", "Diferença"].map((h) => (
              <th key={h} className="px-3 py-2 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((p) => {
            const difference =
              p.counted === null || p.expected === null ? null : p.counted - p.expected;
            return (
              <tr
                key={`${p.box}|${p.lineId}`}
                className={`border-b ${p.extra ? "bg-sky-50" : difference !== null && difference !== 0 ? "bg-amber-50" : ""}`}
              >
                <td className="px-3 py-2 whitespace-nowrap font-medium">{p.box}</td>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2">
                    {p.image && (
                      <img src={p.image} alt="" className="size-8 rounded object-contain" />
                    )}
                    {p.product}
                  </span>
                  {p.extra && <span className="text-xs text-sky-800">Fora da picklist</span>}
                </td>
                <td className="px-3 py-2 tabular-nums">{p.expected ?? "—"}</td>
                <td className="px-3 py-2 tabular-nums">{p.counted ?? "Não conferido"}</td>
                <td className="px-3 py-2 font-semibold tabular-nums">
                  {difference === null ? "—" : difference > 0 ? `+${difference}` : difference}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
