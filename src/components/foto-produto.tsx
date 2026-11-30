import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { buscarFotoProduto } from "@/lib/vmpay.functions";

/** Busca a foto do VM só quando a janela abre; fica em cache no aparelho. */
export function FotoProduto({ id, nome }: { id: number; nome: string }) {
  const buscar = useServerFn(buscarFotoProduto);
  const [falhou, setFalhou] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["foto-produto", id],
    queryFn: () => buscar({ data: { id } }),
    staleTime: Infinity,
    gcTime: 24 * 60 * 60_000,
    retry: 1,
  });
  if (isLoading)
    return (
      <div className="flex h-40 items-center justify-center rounded-2xl border border-border bg-muted/40">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  if (!data?.url || falhou) return null;
  return (
    <div className="flex h-44 items-center justify-center overflow-hidden rounded-2xl border border-border bg-background p-2">
      <img src={data.url} alt={nome} loading="lazy" onError={() => setFalhou(true)} className="max-h-full max-w-full object-contain" />
    </div>
  );
}
