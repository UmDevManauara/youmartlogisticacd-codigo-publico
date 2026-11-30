import { DepartureNotifications } from "@/features/routes/departure-notifications";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { NOME_PAPEL, PAPEIS_PERMITIDOS, geralAuth, papelDoUsuario } from "@/lib/geral-auth";
import { YoumartLoader } from "@/components/youmart-loader";
import { BarChart3, Bell, Boxes, ClipboardCheck, ClipboardList, History, LogOut, Menu, PackageX, UserCog, Smartphone, Warehouse } from "lucide-react";
import { QuebrasSobras } from "@/features/quebras-sobras/quebras-sobras";
import { GestaoMercadoria, PicklistsVM } from "@/features/picklist-cd/picklist-cd";
import { AcessosEquipe } from "@/features/equipe/acessos-equipe";
import { ManagedLocations } from "@/features/locations/managed-locations";
import { LocalRoutes } from '@/features/routes/local-routes';
import { LogisticsHistory } from '@/features/operational-errors/logistics-history';
import { stockHistoryEvent } from '@/features/operational-errors/history-navigation';
import { AbaAplicativo, AbaLinkAplicativo } from "@/features/controle-estoque/aplicativo";
import { AbaHistorico } from "@/features/controle-estoque/historico-aba";
import { AbaCheckup } from "@/features/controle-estoque/checkup";
import { AbaEstoque } from "@/features/controle-estoque/estoque";
import { AbaIndicadores } from "@/features/controle-estoque/indicadores";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import youmartLogo from "@/assets/youmart-logo.png.asset.json";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/painel")({
  head: () => ({ meta: [
    { title: "Painel de Operação — Youmart Logística" },
    { name: "description", content: "Acompanhe a operação, o controle de estoque e a produção da Youmart." },
    { property: "og:title", content: "Painel de Operação — Youmart Logística" },
    { property: "og:description", content: "Acompanhe a operação, o controle de estoque e a produção da Youmart." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Painel,
});

const grupos = [
  { titulo: "Operação do CD", itens: [
    { icon: ClipboardList, label: "Picklists VM" },
    { icon: Boxes, label: "Gestão de Mercadoria" },
    { icon: UserCog, label: "Acessos da equipe" },
    { icon: Warehouse, label: "Gestão de Locais" },
    { icon: ClipboardList, label: "Gestão de Rotas" },
    { icon: History, label: "Histórico" },
  ] },
  { titulo: "Controle de estoque", itens: [
    { icon: Warehouse, label: "Estoque" },
    { icon: Smartphone, label: "Aplicativo" }, { icon: ClipboardList, label: "Demandas" },
    { icon: ClipboardCheck, label: "Checkup" }, { icon: History, label: "Histórico de contagens" },
    { icon: BarChart3, label: "Indicadores" },
  ] },
  { titulo: "Inventários", itens: [
    { icon: PackageX, label: "Quebras e Sobras" },
  ] },
];

function Painel() {
  const navigate = useNavigate();
  const [usuario, setUsuario] = useState<{ nome: string; papel: string } | null>(null);
  useEffect(() => {
    const auth = geralAuth().auth;
    const verificar = async () => {
      const { data } = await auth.getSession();
      const u = data.session?.user;
      const papel = u ? await papelDoUsuario(u.id) : null;
      if (!u || !papel || !(PAPEIS_PERMITIDOS as readonly string[]).includes(papel)) { navigate({ to: "/" }); return; }
      const meta = u.user_metadata as { full_name?: string; name?: string } | undefined;
      setUsuario({ nome: meta?.full_name || meta?.name || u.email || "Usuário", papel });
    };
    void verificar();
    const { data } = auth.onAuthStateChange((evento) => { if (evento === "SIGNED_OUT") navigate({ to: "/" }); });
    return () => data.subscription.unsubscribe();
  }, [navigate]);
  const sair = async () => { await geralAuth().auth.signOut(); navigate({ to: "/" }); };
  const [aberto, setAberto] = useState(true);
  const [mobileAberto, setMobileAberto] = useState(false);
  const [ativo, setAtivo] = useState("Estoque");
  useEffect(() => {
    const open = () => { setAtivo("Histórico"); setMobileAberto(false); };
    window.addEventListener(stockHistoryEvent, open);
    return () => window.removeEventListener(stockHistoryEvent, open);
  }, []);
  const [departureCount,setDepartureCount]=useState(0),[departureSignal,setDepartureSignal]=useState(0);
  const telas: Record<string, React.ReactNode> = {
    "Picklists VM": <PicklistsVM />,
    "Gestão de Mercadoria": <GestaoMercadoria />,
    "Acessos da equipe": <AcessosEquipe />,
    "Gestão de Locais": <ManagedLocations />,
    "Gestão de Rotas": <LocalRoutes />,
    "Histórico": <LogisticsHistory />,
    "Estoque": <AbaEstoque />,
    "Quebras e Sobras": <QuebrasSobras />,
    "Aplicativo": <AbaLinkAplicativo />,
    "Demandas": <AbaAplicativo />,
    "Checkup": <AbaCheckup />,
    "Histórico de contagens": <AbaHistorico />,
    "Indicadores": <AbaIndicadores />,
  };

  if (!usuario) return <main className="app-aurora flex min-h-screen items-center justify-center"><YoumartLoader className="h-32 w-32" /></main>;

  return (
    <div className="theme-light flex min-h-screen gap-3 p-3 sm:gap-4 sm:p-4">
      <DepartureNotifications openSignal={departureSignal} onCount={setDepartureCount} />
      <aside className={cn("panel-card sticky top-3 flex h-[calc(100vh-1.5rem)] shrink-0 flex-col overflow-hidden rounded-3xl p-2 transition-[width] duration-300 sm:top-4 sm:h-[calc(100vh-2rem)] sm:p-3", mobileAberto ? "w-52" : "w-14", aberto ? "sm:w-64" : "sm:w-[76px]")}>
        <div className="flex items-center justify-center py-3"><img src={youmartLogo.url} alt="Youmart Mercado Autônomo" className="h-9 w-9 object-contain transition-all duration-300 sm:h-16 sm:w-16" /></div>
        <div className="mb-3 flex justify-center"><Button variant="ghost" size="icon" aria-label="Alternar menu" onClick={() => { setAberto((v) => !v); setMobileAberto((v) => !v); }} className="rounded-xl text-muted-foreground hover:bg-secondary"><Menu className="size-5" /></Button></div>
        <nav className="flex flex-1 flex-col gap-5 overflow-y-auto overflow-x-hidden">
          {grupos.map((grupo) => <div key={grupo.titulo} className="space-y-1">
            <p className={cn("px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground", mobileAberto ? "block" : "hidden", aberto ? "sm:block" : "sm:hidden")}>{grupo.titulo}</p>
            {grupo.itens.map((item) => <Button key={item.label} variant="ghost" title={item.label} aria-label={item.label} aria-current={ativo === item.label ? "page" : undefined} onClick={() => { setAtivo(item.label); setMobileAberto(false); }} className={cn("h-auto min-h-10 w-full justify-start gap-3 whitespace-normal rounded-2xl px-3 py-2.5 text-left text-sm font-normal", ativo === item.label ? "border border-border bg-secondary font-medium text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground")}><item.icon className={cn("size-4 shrink-0", ativo === item.label && "text-primary")} /><span className={cn("min-w-0 leading-tight", mobileAberto ? "block" : "hidden", aberto ? "sm:block" : "sm:hidden")}>{item.label}</span></Button>)}
          </div>)}
        </nav>
        <Button variant="ghost" onClick={() => void sair()} className="mt-3 h-auto w-full justify-start gap-3 rounded-2xl px-3 py-2.5 text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground"><LogOut className="size-4 shrink-0" /><span className={cn(mobileAberto ? "block" : "hidden", aberto ? "sm:block" : "sm:hidden")}>Sair</span></Button>
        <p className={cn("pt-3 text-center text-[10px] text-muted-foreground", mobileAberto ? "block" : "hidden", aberto ? "sm:block" : "sm:hidden")}>Youmart Logística · v1.0</p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <header className="panel-card flex min-h-16 items-center justify-between gap-3 rounded-3xl px-4 py-3 sm:px-6">
          <div className="min-w-0"><h1 className="truncate text-lg font-semibold">{ativo}</h1><p className="text-xs text-muted-foreground">Unidade Manaus · turno da manhã</p></div>
          <div className="flex items-center gap-2 sm:gap-4"><Button variant="ghost" size="icon" aria-label={`Notificações · ${departureCount} pedidos de liberação`} onClick={()=>setDepartureSignal(n=>n+1)} className="relative rounded-full hover:bg-secondary"><Bell className="size-4" />{departureCount>0&&<span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-xs font-bold text-white">{departureCount}</span>}</Button><div className="hidden text-right sm:block"><p className="text-sm font-semibold leading-tight">{usuario.nome}</p><Badge className="rounded-full bg-primary/10 text-[10px] uppercase tracking-widest text-primary hover:bg-primary/10">{NOME_PAPEL[usuario.papel] ?? usuario.papel}</Badge></div></div>
        </header>
        <main className="min-w-0 pb-5">{telas[ativo]}</main>
      </div>
    </div>
  );
}
