import { lazy, Suspense, useEffect, useState, useCallback } from "react";
import { Boxes, PackageCheck, Truck, LoaderCircle } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { MerchandiseCounts } from "./management-model";
type CountProps = {
  onCounts?: (counts: MerchandiseCounts) => void;
  onReady?: (view: string) => void;
  onLoadError?: (message: string) => void;
  active?: boolean;
};

const Management = lazy(() => import("./cd-management"));
const VMLists = lazy(() => import("./vm-picklists"));

export function PicklistsVM() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const loading = <p className="p-4 text-sm text-muted-foreground">Carregando picklists do VM…</p>;
  if (!mounted) return loading;
  return (
    <Suspense fallback={loading}>
      <VMLists />
    </Suspense>
  );
}

// Browser-only operational panel. Server endpoints revalidate every access.
export function PicklistCD(props: CountProps = {}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const loading = <p className="p-4 text-sm text-muted-foreground">Carregando separação…</p>;
  if (!mounted) return loading;
  return (
    <Suspense fallback={loading}>
      <Management view="separacao" {...props} />
    </Suspense>
  );
}

export function TransporteCD(props: CountProps = {}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const loading = <p className="p-4 text-sm text-muted-foreground">Carregando transporte…</p>;
  if (!mounted) return loading;
  return (
    <Suspense fallback={loading}>
      <Management view="transporte" {...props} />
    </Suspense>
  );
}

export function AbastecimentoCD(props: CountProps = {}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const loading = <p className="p-4 text-sm text-muted-foreground">Carregando abastecimento…</p>;
  if (!mounted) return loading;
  return (
    <Suspense fallback={loading}>
      <Management view="abastecimento" {...props} />
    </Suspense>
  );
}

export function GestaoMercadoria() {
  const [counts, setCounts] = useState<MerchandiseCounts | null>(null);
  const [active, setActive] = useState("separacao"),
    [readyViews, setReadyViews] = useState<string[]>([]),
    [loadError, setLoadError] = useState(""),
    [attempt, setAttempt] = useState(0);
  const markReady = useCallback(
    (view: string) => setReadyViews((old) => (old.includes(view) ? old : [...old, view])),
    [],
  );
  const ready = readyViews.length === 3 && counts !== null;
  return (
    <section aria-busy={!ready}>
      {!ready && (
        <div
          className="flex min-h-64 flex-col items-center justify-center gap-4 rounded-2xl border border-border bg-background p-8 text-center"
          role={loadError ? "alert" : "status"}
        >
          {!loadError && (
            <LoaderCircle className="size-8 animate-spin text-primary" aria-hidden="true" />
          )}
          <p className="font-medium">
            {loadError
              ? "Não foi possível carregar a Gestão de Mercadoria"
              : "Carregando Gestão de Mercadoria…"}
          </p>
          <p className="max-w-md text-sm text-muted-foreground">
            {loadError || "Preparando separação, transporte, abastecimento e contadores."}
          </p>
          {loadError && (
            <button
              className="rounded-xl bg-primary px-5 py-3 text-primary-foreground"
              onClick={() => {
                setLoadError("");
                setReadyViews([]);
                setCounts(null);
                setAttempt((n) => n + 1);
              }}
            >
              Tentar novamente
            </button>
          )}
        </div>
      )}
      <div hidden={!ready}>
        <Tabs key={attempt} value={active} onValueChange={setActive} className="space-y-3">
          <div className="overflow-x-auto pb-1">
            <TabsList className="h-auto min-w-max rounded-2xl border border-border bg-background p-1.5 shadow-sm">
              <TabsTrigger value="separacao" className="gap-2 rounded-xl px-4 py-2.5">
                <Boxes className="size-4" />
                Separação{" "}
                <span
                  className={
                    counts?.alertasRotaErrada?.separacao ? "font-black text-red-700" : undefined
                  }
                  title={counts?.alertasRotaErrada?.separacao ? "CAIXA EM ROTA ERRADA" : undefined}
                >
                  ({counts?.separacao ?? "…"})
                </span>
              </TabsTrigger>
              <TabsTrigger value="transporte" className="gap-2 rounded-xl px-4 py-2.5">
                <Truck className="size-4" />
                Transporte da mercadoria{" "}
                <span
                  className={
                    counts?.alertasRotaErrada?.transporte ? "font-black text-red-700" : undefined
                  }
                  title={counts?.alertasRotaErrada?.transporte ? "CAIXA EM ROTA ERRADA" : undefined}
                >
                  ({counts?.transporte ?? "…"})
                </span>
              </TabsTrigger>
              <TabsTrigger value="abastecimento" className="gap-2 rounded-xl px-4 py-2.5">
                <PackageCheck className="size-4" />
                Abastecimento{" "}
                <span
                  className={
                    counts?.alertasRotaErrada?.abastecimento ? "font-black text-red-700" : undefined
                  }
                  title={
                    counts?.alertasRotaErrada?.abastecimento ? "CAIXA EM ROTA ERRADA" : undefined
                  }
                >
                  ({counts?.abastecimento ?? "…"})
                </span>
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent
            forceMount
            hidden={active !== "separacao"}
            value="separacao"
            className="mt-0"
          >
            <PicklistCD
              onCounts={setCounts}
              onReady={markReady}
              onLoadError={setLoadError}
              active={active === "separacao"}
            />
          </TabsContent>
          <TabsContent
            forceMount
            hidden={active !== "transporte"}
            value="transporte"
            className="mt-0"
          >
            <TransporteCD
              onCounts={setCounts}
              onReady={markReady}
              onLoadError={setLoadError}
              active={active === "transporte"}
            />
          </TabsContent>
          <TabsContent
            forceMount
            hidden={active !== "abastecimento"}
            value="abastecimento"
            className="mt-0"
          >
            <AbastecimentoCD
              onCounts={setCounts}
              onReady={markReady}
              onLoadError={setLoadError}
              active={active === "abastecimento"}
            />
          </TabsContent>
        </Tabs>
      </div>
    </section>
  );
}
