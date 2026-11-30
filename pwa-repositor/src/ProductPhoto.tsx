import { useModalScrollLock } from "./useModalScrollLock";
import { useEffect, useState } from "react";
import { Package, X } from "lucide-react";
import type { Product } from "./domain";
export default function ProductPhoto({ product }: { product: Product }) {
  const [failed, setFailed] = useState(false),
    [open, setOpen] = useState(false),
    [loaded, setLoaded] = useState(false);
  useModalScrollLock(open);
  useEffect(() => {
    setFailed(false);
    setLoaded(false);
    setOpen(false);
  }, [product.imageUrl]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  const valid = product.imageUrl?.startsWith("https://") && !failed;
  return (
    <>
      <button
        className={"product-photo" + (valid && !loaded ? " photo-loading" : "")}
        aria-busy={!!valid && !loaded}
        disabled={!valid}
        aria-label={"Ampliar foto de " + product.name}
        onClick={() => setOpen(true)}
      >
        {valid ? (
          <img
            src={product.imageUrl}
            alt={product.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        ) : (
          <Package size={27} />
        )}
      </button>
      {open && valid && (
        <div
          className="photo-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={product.name}
          onClick={() => setOpen(false)}
        >
          <button aria-label="Fechar foto" autoFocus>
            <X />
          </button>
          <img src={product.imageUrl} alt={product.name} />
          <p>{product.name}</p>
        </div>
      )}
    </>
  );
}
