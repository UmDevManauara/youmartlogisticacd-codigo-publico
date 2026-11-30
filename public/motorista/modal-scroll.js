// Keep the page anchored while any native dialog is open, including stacked dialogs.
(() => {
  let restore;
  function sync() {
    if (document.querySelector("dialog[open]")) {
      if (restore) return;
      const body = document.body,
        root = document.documentElement;
      const x = scrollX,
        y = scrollY;
      const previous = Object.fromEntries(
        ["position", "top", "left", "width", "overflow"].map((k) => [k, body.style[k]]),
      );
      const overflow = root.style.overflow;
      Object.assign(body.style, {
        position: "fixed",
        top: `-${y}px`,
        left: `-${x}px`,
        width: "100%",
        overflow: "hidden",
      });
      root.style.overflow = "hidden";
      restore = () => {
        Object.assign(body.style, previous);
        root.style.overflow = overflow;
        window.scrollTo({ left: x, top: y, behavior: "instant" });
      };
    } else if (restore) {
      restore();
      restore = undefined;
    }
  }
  new MutationObserver(sync).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["open"],
  });
  document.addEventListener(
    "touchmove",
    (e) => {
      if (!restore) return;
      const dialog = e.target instanceof Element ? e.target.closest("dialog[open]") : null;
      const top = [...document.querySelectorAll("dialog[open]")].at(-1);
      if (!dialog || dialog !== top) e.preventDefault();
    },
    { passive: false },
  );
  sync();
})();
