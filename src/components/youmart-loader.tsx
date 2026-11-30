import loadingAsset from "@/assets/youmart-loading.svg.asset.json";
import { cn } from "@/lib/utils";

export function YoumartLoader({ className }: { className?: string }) {
  return (
    <img
      src={loadingAsset.url}
      alt="Carregando YouMart"
      className={cn("h-24 w-24", className)}
    />
  );
}
