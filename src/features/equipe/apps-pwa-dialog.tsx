import { useState } from "react";
import { Check, Copy, PackageCheck, Smartphone, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function AppsPwaDialog() {
  const [open, setOpen] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [linkManual, setLinkManual] = useState("");
  async function copiar() {
    const link = new URL("/separacao/instalar.html", window.location.origin).href;
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      setLinkManual("");
    } catch {
      setLinkManual(link);
      setCopiado(false);
    }
  }
  return (
    <>
      <Button
        variant="outline"
        className="h-9 gap-1.5 rounded-xl"
        onClick={() => {
          setOpen(true);
          setCopiado(false);
          setLinkManual("");
        }}
      >
        <Smartphone className="size-4" />
        Apps PWA
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="theme-light bg-background text-foreground sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Apps da equipe</DialogTitle>
            <DialogDescription>
              Copie o link de instalação para enviar ao colaborador.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => void copiar()}
              className="flex w-full items-center gap-3 rounded-xl border border-border p-3 text-left transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <PackageCheck className="size-5 shrink-0 text-muted-foreground" />
              <span className="flex-1">
                <span className="block text-sm font-medium">App Separação</span>
                <span className="block text-xs text-muted-foreground">
                  Copiar link de instalação
                </span>
              </span>
              {copiado ? (
                <Check className="size-4 text-primary" />
              ) : (
                <Copy className="size-4 text-muted-foreground" />
              )}
            </button>
            <a
              href="/motorista/instalar.html"
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center gap-3 rounded-xl border border-border p-3 text-left hover:bg-muted"
            >
              <Truck className="size-5 shrink-0 text-primary" />
              <span className="flex-1">
                <span className="block text-sm font-medium">PWA Motorista</span>
                <span className="block text-xs text-muted-foreground">
                  Abrir página de instalação
                </span>
              </span>
              <Smartphone className="size-4" />
            </a>
            <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
              Para testar o fluxo completo com as caixas reais da Youmart CD, crie uma rota na aba
              Gestão de Rotas e vincule a separação.
            </p>
            <a
              href="/abastecimento/instalar.html"
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center gap-3 rounded-xl border border-border p-3 text-left hover:bg-muted"
            >
              <PackageCheck className="size-5 shrink-0 text-primary" />
              <span className="flex-1">
                <span className="block text-sm font-medium">PWA Abastecimento</span>
                <span className="block text-xs text-muted-foreground">
                  Instalar · acesso de Repositor
                </span>
              </span>
              <Smartphone className="size-4" />
            </a>
          </div>
          {copiado && (
            <p role="status" className="text-xs text-primary">
              Link do App Separação copiado.
            </p>
          )}
          {linkManual && (
            <div className="space-y-2">
              <p role="status" className="text-xs text-muted-foreground">
                O navegador não permitiu copiar. Selecione e copie o link abaixo:
              </p>
              <Input
                aria-label="Link de instalação do App Separação"
                readOnly
                value={linkManual}
                onFocus={(e) => e.target.select()}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
