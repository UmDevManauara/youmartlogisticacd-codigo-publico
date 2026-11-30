import { useEffect } from "react";

let locks = 0;
let restore: (() => void) | undefined;
export function useModalScrollLock(active = true) {
  useEffect(() => {
    if (!active) return;
    if (locks++ === 0) {
      const x = window.scrollX,
        y = window.scrollY;
      const body = document.body;
      const old = {
        position: body.style.position,
        top: body.style.top,
        left: body.style.left,
        width: body.style.width,
        overflow: body.style.overflow,
      };
      const overflow = document.documentElement.style.overflow;
      Object.assign(body.style, {
        position: "fixed",
        top: `-${y}px`,
        left: `-${x}px`,
        width: "100%",
        overflow: "hidden",
      });
      document.documentElement.style.overflow = "hidden";
      restore = () => {
        Object.assign(body.style, old);
        document.documentElement.style.overflow = overflow;
        window.scrollTo({ left: x, top: y, behavior: "instant" });
      };
    }
    return () => {
      if (--locks === 0) {
        restore?.();
        restore = undefined;
      }
    };
  }, [active]);
}
