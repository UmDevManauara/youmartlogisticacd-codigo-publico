import { startDiagnostics } from "./diagnostics";
import ReactDOM from "react-dom/client";
import App from "./App";
import ConnectedApp from "./ConnectedApp";
import ManagementLabel from "./ManagementLabel";
import "./style.css";
import { connectionStatus } from "./connection";
if (new URLSearchParams(location.search).get("demo") !== "1") startDiagnostics();
ReactDOM.createRoot(document.getElementById("root")!).render(
  new URLSearchParams(location.search).get("mode") === "management-label" ? (
    <ManagementLabel />
  ) : new URLSearchParams(location.search).get("demo") === "1" ? (
    <App />
  ) : (
    <ConnectedApp />
  ),
);
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  let reloading = false;
  let interacted = false;
  const markInteraction = () => {
    interacted = true;
  };
  window.addEventListener("pointerdown", markInteraction, { once: true, capture: true });
  window.addEventListener("keydown", markInteraction, { once: true, capture: true });
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // An update discovered on resume must not destroy an open operation or draft.
    if (reloading || interacted || document.hidden || connectionStatus().queued) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker
    .register("./sw.js", { updateViaCache: "none" })
    .then((registration) => {
      const update = () => registration.update().catch(console.error);
      void update();
      window.addEventListener("focus", update);
      window.addEventListener("pageshow", update);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") void update();
      });
    })
    .catch(console.error);
}
