import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { YoumartLoader } from "@/components/youmart-loader";
import { listarIndicadores, salvarIndicador, type IndicadorMes } from "@/lib/indicadores.functions";
import { cn } from "@/lib/utils";
import { Bar, BarChart, LabelList, Legend, ResponsiveContainer, XAxis } from "recharts";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("pt-BR"));
const pct = (v: number | null, casas = 0) => (v == null ? "—" : `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`);
const acItem = (m?: IndicadorMes) => (m && m.tipos ? (m.acurados ?? 0) / m.tipos : null);
const acGlobal = (m?: IndicadorMes) => (m && m.totalVm ? (m.totalCd ?? 0) / m.totalVm : null);
const cor = (v: number | null) => (v == null ? "text-muted-foreground" : v >= 0.8 ? "text-accent" : v >= 0.7 ? "text-primary" : "text-destructive");

type Form = { sku: string; totalVm: string; totalCd: string; acurados: string; divergencias: string };

export function AbaIndicadores() {
  const ano = new Date().getFullYear();
  const listar = useServerFn(listarIndicadores);
  const salvar = useServerFn(salvarIndicador);
  const [dados, setDados] = useState<IndicadorMes[] | null>(null);
  const [editando, setEditando] = useState<number | null>(null);
  const [form, setForm] = useState<Form>({ sku: "", totalVm: "", totalCd: "", acurados: "", divergencias: "" });
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try { setDados(await listar({ data: { ano } })); } catch (e) { toast.error((e as Error).message); setDados([]); }
  }, [listar, ano]);
  useEffect(() => { void carregar(); }, [carregar]);

  if (!dados) return <div className="flex justify-center p-16"><YoumartLoader className="h-24 w-24" /></div>;

  const porMes = new Map(dados.map((d) => [d.mes, d]));
  const comDados = dados.filter((d) => d.tipos);
  const ultimo = comDados[comDados.length - 1];
  const media = comDados.length ? comDados.reduce((s, d) => s + (acItem(d) ?? 0), 0) / comDados.length : null;

  const abrir = (mes: number) => {
    const m = porMes.get(mes);
    const s = (v?: number | null) => (v == null ? "" : String(v));
    setForm({ sku: s(m?.sku), totalVm: s(m?.totalVm), totalCd: s(m?.totalCd), acurados: s(m?.acurados), divergencias: s(m?.divergencias) });
    setEditando(mes);
  };
  const gravar = async () => {
    if (editando == null) return;
    const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.round(Number(v.replace(/\./g, "").replace(",", ".")) || 0)));
    setSalvando(true);
    try {
      await salvar({ data: { ano, mes: editando, sku: num(form.sku), totalVm: num(form.totalVm), totalCd: num(form.totalCd), acurados: num(form.acurados), divergencias: num(form.divergencias) } });
      toast.success("Mês salvo");
      setEditando(null);
      await carregar();
    } catch (e) { toast.error((e as Error).message); } finally { setSalvando(false); }
  };

  const exportar = () => {
    const cab = ["Mês", "SKU", "Total VM", "Total CD", "Tipos de produtos", "Acurados", "Divergências", "Acuracidade", "Acuracidade global"];
    const linhas = MESES.map((nome, i) => {
      const m = porMes.get(i + 1);
      return [nome, m?.sku ?? "", m?.totalVm ?? "", m?.totalCd ?? "", m?.tipos ?? "", m?.acurados ?? "", m?.divergencias ?? "", pct(acItem(m)), pct(acGlobal(m), 2)];
    });
    const csv = "\uFEFF" + [cab, ...linhas].map((l) => l.join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `acuracidade-${ano}.csv`;
    a.click();
  };

  const kpis = [
    { t: `Acuracidade · ${ultimo ? MESES[ultimo.mes - 1] : "—"}`, v: pct(acItem(ultimo)), c: cor(acItem(ultimo)) },
    { t: `Média de ${ano}`, v: pct(media), c: cor(media) },
    { t: "SKUs no CD", v: fmt(ultimo?.sku), c: "" },
    { t: "Divergências (último mês)", v: fmt(ultimo?.divergencias), c: "" },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.t} className="panel-card rounded-3xl p-5">
            <p className="text-xs text-muted-foreground">{k.t}</p>
            <p className={cn("mt-1 text-2xl font-semibold", k.c)}>{k.v}</p>
          </div>
        ))}
      </div>

      <div className="panel-card rounded-3xl p-5">
        <p className="mb-4 text-sm font-semibold">Evolução da acuracidade em {ano}</p>
        <div className="flex h-44 items-end gap-2">
          {MESES.map((nome, i) => {
            const v = acItem(porMes.get(i + 1));
            return (
              <div key={nome} className="flex flex-1 flex-col items-center gap-1">
                <span className={cn("text-[10px] font-medium", cor(v))}>{v == null ? "" : pct(v)}</span>
                <div className="flex h-32 w-full items-end rounded-lg bg-secondary/50">
                  <div className={cn("w-full rounded-lg", v == null ? "" : v >= 0.8 ? "bg-accent" : v >= 0.7 ? "bg-primary" : "bg-destructive")} style={{ height: `${(v ?? 0) * 100}%` }} />
                </div>
                <span className="text-[10px] text-muted-foreground">{nome.slice(0, 3)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel-card rounded-3xl p-5">
        <p className="mb-2 text-sm font-semibold">Resumo por mês</p>
        <div className="h-64 w-full">
          <ResponsiveContainer>
            <BarChart data={comDados.map((d) => ({ mes: (MESES[d.mes - 1] ?? "").slice(0, 3), SKU: d.sku, "Tipos de produtos": d.tipos, Acurados: d.acurados, "Divergências": d.divergencias }))} barGap={2} margin={{ top: 18, right: 4, left: 4, bottom: 0 }}>
              <XAxis dataKey="mes" tickLine={false} axisLine={false} fontSize={11} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
              {([["SKU", "var(--chart-1)"], ["Tipos de produtos", "var(--chart-2)"], ["Acurados", "var(--chart-3)"], ["Divergências", "var(--chart-4)"]] as const).map(([k, c]) => (
                <Bar key={k} dataKey={k} fill={c} radius={[4, 4, 0, 0]}>
                  <LabelList dataKey={k} position="top" fontSize={9} formatter={(v: unknown) => (typeof v === "number" ? v.toLocaleString("pt-BR") : "")} />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="panel-card overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between gap-2 p-5">
          <p className="text-sm font-semibold">Acuracidade {ano}</p>
          <Button variant="outline" size="sm" className="rounded-full" onClick={exportar}><Download className="size-4" /> Exportar</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-secondary/60 text-xs text-muted-foreground">
              <tr>{["Mês", "SKU", "Total VM", "Total CD", "Tipos de produtos", "Acurados", "Divergências", "Acuracidade", "Acur. global", ""].map((h) => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {MESES.map((nome, i) => {
                const m = porMes.get(i + 1);
                const a = acItem(m);
                return (
                  <tr key={nome} className="hover:bg-secondary/30">
                    <td className="px-3 py-2 font-medium">{nome}</td>
                    <td className="px-3 py-2">{fmt(m?.sku)}</td>
                    <td className="px-3 py-2">{fmt(m?.totalVm)}</td>
                    <td className="px-3 py-2">{fmt(m?.totalCd)}</td>
                    <td className="px-3 py-2">{fmt(m?.tipos)}</td>
                    <td className="px-3 py-2 font-semibold">{fmt(m?.acurados)}</td>
                    <td className="px-3 py-2">{fmt(m?.divergencias)}</td>
                    <td className={cn("px-3 py-2 font-semibold", cor(a))}>{pct(a)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{pct(acGlobal(m), 2)}</td>
                    <td className="px-3 py-2">{ano * 12 + i + 1 < 2026 * 12 + 9 ? (<Button variant="ghost" size="icon" aria-label={`Editar ${nome}`} onClick={() => abrir(i + 1)}><Pencil className="size-4" /></Button>) : (<span className="text-[10px] uppercase tracking-wide text-muted-foreground">Sistema</span>)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={editando != null} onOpenChange={(o) => !o && setEditando(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editando ? `${MESES[editando - 1]} de ${ano}` : ""}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {([["sku", "SKU"], ["totalVm", "Total de produtos VM"], ["totalCd", "Total de produtos CD"], ["acurados", "Produtos acurados"], ["divergencias", "Divergências"]] as const).map(([k, l]) => (
              <div key={k} className="space-y-1">
                <Label>{l}</Label>
                <Input inputMode="numeric" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Tipos de produtos = acurados + divergências (calculado).</p>
          <DialogFooter><Button disabled={salvando} onClick={() => void gravar()}>{salvando ? "Salvando…" : "Salvar"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
