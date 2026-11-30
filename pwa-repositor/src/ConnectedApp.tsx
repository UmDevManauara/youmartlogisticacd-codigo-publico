import { useEffect, useState } from "react";
import {
  Boxes,
  Cloud,
  CloudOff,
  Check,
  LoaderCircle,
  AlertTriangle,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Download,
} from "lucide-react";
import App from "./App";
import Scanner from "./Scanner";
import {
  api,
  connectUser,
  connectionStatus,
  deviceId,
  downloadDraft,
  discardDraft,
  disconnectUser,
  NetworkError,
  refresh,
  sync,
  type User,
  type Device,
} from "./connection";

function SessionApp() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [device, setDevice] = useState<Device | null>(null);
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [code, setCode] = useState(""),
    [scan, setScan] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [status, setStatus] = useState(connectionStatus()),
    [online, setOnline] = useState(navigator.onLine),
    [reauth, setReauth] = useState(false),
    [resuming, setResuming] = useState(false);
  useEffect(() => {
    if (status.authRequired) setReauth(true);
  }, [status.authRequired]);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ym-cd-resume-sync", { detail: resuming }));
  }, [resuming]);
  async function load() {
    const { user: u } = await api<{ user: User }>("me");
    await connectUser(u);
    setUser(u);
    const { device: d } = await api<{ device: Device | null }>("device?id=" + deviceId());
    setDevice(d);
    localStorage.setItem(
      "ym-cd-last-session",
      JSON.stringify({ user: u, device: d, at: Date.now() }),
    );
    if (d) await refresh();
  }
  useEffect(() => {
    load()
      .catch(async (e) => {
        if ((e as NetworkError).status === 0) {
          try {
            const previous = JSON.parse(localStorage.getItem("ym-cd-last-session") || "null");
            if (previous && Date.now() - previous.at < 86400000) {
              await connectUser(previous.user);
              setUser(previous.user);
              setDevice(previous.device);
            }
          } catch {}
        }
        if ((e as NetworkError).status !== 401) setError((e as Error).message);
      })
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    const change = () => setStatus(connectionStatus());
    const net = () => setOnline(navigator.onLine);
    window.addEventListener("ym-cd-change", change);
    window.addEventListener("online", net);
    window.addEventListener("offline", net);
    return () => {
      window.removeEventListener("ym-cd-change", change);
      window.removeEventListener("online", net);
      window.removeEventListener("offline", net);
    };
  }, []);
  useEffect(() => {
    if (!user || !device) return;
    let stopped = false,
      running = false,
      resumePending = false;
    const update = async () => {
      if (stopped || running || document.hidden || !navigator.onLine || reauth) return;
      running = true;
      try {
        await sync();
        await refresh();
        setError("");
      } catch (e) {
        if ([401, 403].includes((e as NetworkError).status)) setReauth(true);
        setError((e as Error).message);
      } finally {
        running = false;
        if (resumePending && !document.hidden) {
          resumePending = false;
          void update();
        } else setResuming(false);
      }
    };
    const resume = () => {
      if (document.hidden || !navigator.onLine || reauth) return;
      setResuming(true);
      if (running) resumePending = true;
      else void update();
    };
    const stream = new EventSource("/api/pwa/events");
    stream.addEventListener("changed", () => void update());
    const timer = setInterval(() => void update(), 15000);
    window.addEventListener("online", update);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", resume);
    void update();
    return () => {
      stopped = true;
      stream.close();
      clearInterval(timer);
      window.removeEventListener("online", update);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [user?.id, device?.nome, reauth]);
  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("login", { email, password });
      setPassword("");
      await load();
      setReauth(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function activate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ device: Device }>("device", { id: deviceId(), name, code });
      setCode("");
      setDevice(result.device);
      localStorage.setItem(
        "ym-cd-last-session",
        JSON.stringify({ user, device: result.device, at: Date.now() }),
      );
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (loading)
    return (
      <main className="connection-page connection-loading-page">
        <div className="connection-loading-icon" aria-hidden="true">
          <Boxes size={42} strokeWidth={1.8} />
        </div>
        <p>Conectando à operação…</p>
        <div className="connection-loading-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      </main>
    );
  if (!user || reauth)
    return (
      <main className="connection-page">
        <img className="connection-logo" src="./youmart-logo.png" alt="Youmart" />
        <span className="eyebrow">OPERAÇÃO DO CD</span>
        <h1>Vamos separar.</h1>
        <p>Entre com o acesso criado pela gestão.</p>
        <form onSubmit={login}>
          <label>
            E-mail
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Senha
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? "Entrando…" : "Entrar"} <ShieldCheck size={20} />
          </button>
        </form>
      </main>
    );
  if (!device)
    return (
      <main className="connection-page">
        <QrCode size={42} />
        <h1>Conecte este aparelho.</h1>
        <p>Olá, {user.name}. No VMpay, abra VMstock → Smartphones → Ativar novo smartphone.</p>
        <form onSubmit={activate}>
          <label>
            Digite seu nome
            <input
              placeholder="Digite seu nome"
              autoComplete="name"
              required
              minLength={2}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button type="button" className="secondary" onClick={() => setScan(true)}>
            <QrCode /> Escanear QR do VM
          </button>
          <label>
            Ou cole o código de ativação
            <textarea
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              rows={3}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy || !code.trim()}>
            {busy ? "Ativando…" : "Ativar aparelho"}
          </button>
          <p className="hint">
            A credencial fica protegida no servidor. O código não é salvo neste navegador.
          </p>
        </form>
        {scan && (
          <Scanner
            mode="qr"
            close={() => setScan(false)}
            found={(value) => {
              setCode(value);
              setScan(false);
            }}
          />
        )}
      </main>
    );
  const syncLabel = !online
    ? "Offline · rascunho neste aparelho"
    : status.error || error || status.blocked
      ? "Precisa revisar"
      : status.syncing || status.queued
        ? "Sincronizando…"
        : "Sincronizado";
  const connectionControl = (
    <details
      className={`connection-menu header-sync ${!online ? "offline" : status.error || error || status.blocked ? "warning" : ""}`}
      onClick={(event) => {
        if ((event.target as Element).closest("button")) event.currentTarget.open = false;
      }}
    >
      <summary aria-label={`Sincronização: ${syncLabel}`} title={syncLabel}>
        <span className="sync-cloud" aria-hidden="true">
          {online ? <Cloud size={30} /> : <CloudOff size={30} />}
          {online && (
            <span className="sync-cloud-state">
              {status.error || error || status.blocked ? (
                <AlertTriangle size={12} />
              ) : status.syncing || status.queued ? (
                <LoaderCircle size={13} className="sync-cloud-spinner" />
              ) : (
                <Check size={13} />
              )}
            </span>
          )}
        </span>
      </summary>
      <div className="operation-menu-list sync-popover">
        <strong role="status">{syncLabel}</strong>
        {!!status.queued && <small>{status.queued} alterações aguardando envio.</small>}
        {!!status.pendingVm && <small>{status.pendingVm} separações aguardando confirmação.</small>}
        {(status.error || error) && <p className="sync-error">{status.error || error}</p>}
        <button
          title="Atualizar operação"
          aria-label="Atualizar operação"
          onClick={() =>
            void sync(true)
              .then(refresh)
              .catch((e) => setError(e.message))
          }
        >
          <RefreshCw size={16} /> Atualizar operação
        </button>
        <button title="Reconectar VM" aria-label="Reconectar VM" onClick={() => setDevice(null)}>
          <QrCode size={16} /> Conexão do aparelho
        </button>
        <button
          title="Sair"
          aria-label="Sair"
          onClick={async () => {
            if (status.queued) {
              setError("Envie ou exporte seu rascunho antes de sair.");
              return;
            }
            await api("logout", {});
            disconnectUser();
            localStorage.removeItem("ym-cd-last-session");
            setUser(null);
            setDevice(null);
          }}
        >
          <LogOut size={16} /> Sair
        </button>
      </div>
    </details>
  );
  return (
    <>
      {(status.error || error) && (
        <div className="connection-warning" role="alert">
          {status.error || error}
          {status.blocked && (
            <div>
              <button onClick={downloadDraft}>
                <Download size={16} /> Exportar rascunho
              </button>
              <button
                onClick={() => {
                  if (
                    window.confirm(
                      "Salvou seu rascunho? Descartar as alterações locais e carregar a versão da gestão?",
                    )
                  )
                    void discardDraft();
                }}
              >
                Carregar versão da gestão
              </button>
            </div>
          )}
        </div>
      )}
      {resuming && (
        <div className="resume-barrier" role="status">
          <span>Sincronizando…</span>
        </div>
      )}
      <App connected userName={user.name} userId={user.id} connectionControl={connectionControl} />
    </>
  );
}

export default function ConnectedApp() {
  const [ownership, setOwnership] = useState<"waiting" | "own" | "other">("waiting");
  useEffect(() => {
    let release = () => {},
      stopped = false;
    if (!navigator.locks) {
      setOwnership("own");
      return;
    }
    void navigator.locks
      .request("youmart-cd-active-window", { ifAvailable: true }, async (lock) => {
        if (stopped) return;
        if (!lock) {
          setOwnership("other");
          return;
        }
        setOwnership("own");
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      })
      .catch(() => {
        if (!stopped) setOwnership("other");
      });
    return () => {
      stopped = true;
      release();
    };
  }, []);
  if (ownership === "waiting")
    return (
      <main className="connection-page connection-loading-page">
        <div className="connection-loading-icon" aria-hidden="true">
          <Boxes size={42} strokeWidth={1.8} />
        </div>
        <p>Abrindo sua operação…</p>
        <div className="connection-loading-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      </main>
    );
  if (ownership === "other")
    return (
      <main className="connection-page">
        <SmartphoneIcon />
        <h1>O PWA já está aberto.</h1>
        <p>
          Use a outra janela de separação ou feche-a para continuar aqui. Isso protege seu rascunho
          contra alterações simultâneas.
        </p>
        <button className="primary" onClick={() => location.reload()}>
          Tentar novamente
        </button>
      </main>
    );
  return <SessionApp />;
}
function SmartphoneIcon() {
  return <ShieldCheck size={42} />;
}
