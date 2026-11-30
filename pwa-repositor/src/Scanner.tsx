import { useModalScrollLock } from "./useModalScrollLock";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Keyboard, SwitchCamera, Zap, ZapOff, X, ScanLine } from "lucide-react";

type Detector = { detect: (video: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
export default function Scanner({
  found,
  close,
  mode = "barcode",
}: {
  mode?: "barcode" | "qr";
  found: (code: string) => void;
  close: () => void;
}) {
  useModalScrollLock();
  const video = useRef<HTMLVideoElement>(null),
    track = useRef<MediaStreamTrack>();
  const [manual, setManual] = useState(""),
    [typing, setTyping] = useState(false),
    [error, setError] = useState("");
  const [facing, setFacing] = useState<"environment" | "user">("environment"),
    [torch, setTorch] = useState(false),
    [torchSupported, setTorchSupported] = useState(false);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);
  const [resuming, setResuming] = useState(false);
  useEffect(() => {
    const change = (event: Event) => setResuming(Boolean((event as CustomEvent).detail));
    window.addEventListener("ym-cd-resume-sync", change);
    return () => window.removeEventListener("ym-cd-resume-sync", change);
  }, []);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  useEffect(() => {
    let stopped = false,
      stream: MediaStream | undefined,
      timer: ReturnType<typeof setTimeout>;
    setReady(false);
    setTorch(false);
    setTorchSupported(false);
    setError("");
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error("camera");
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        track.current = stream.getVideoTracks()[0];
        const capabilities = track.current?.getCapabilities?.() as
          (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        setTorchSupported(!!capabilities?.torch);
        video.current!.srcObject = stream;
        await video.current!.play();
        if (stopped) return;
        setReady(true);
        const Native = (
          window as unknown as {
            BarcodeDetector?: new (options: { formats: string[] }) => Detector;
          }
        ).BarcodeDetector;
        if (!Native) {
          setError(
            "Leitura automática indisponível neste navegador. Use a entrada manual ou um leitor físico.",
          );
          return;
        }
        const detector = new Native({
          formats: mode === "qr" ? ["qr_code"] : ["ean_13", "ean_8", "code_128", "upc_a", "upc_e"],
        });
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video.current!);
            if (stopped) return;
            if (codes[0]) {
              found(codes[0].rawValue);
              return;
            }
          } catch {}
          timer = setTimeout(tick, 250);
        };
        void tick();
      } catch {
        if (!stopped)
          setError(
            "Câmera indisponível. Permita o acesso ou toque no teclado para digitar o código.",
          );
      }
    };
    // Stop the camera while the operator uses the keyboard.
    if (!typing && visible && !resuming) void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      track.current = undefined;
    };
  }, [facing, typing, visible, resuming]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener("keydown", key);
      if (!before?.matches("input,textarea,select")) before?.focus({ preventScroll: true });
    };
  }, []);
  async function toggleTorch() {
    try {
      await track.current?.applyConstraints({
        advanced: [{ torch: !torch } as MediaTrackConstraintSet],
      });
      setTorch(!torch);
    } catch {
      setError("Não foi possível acionar a lanterna nesta câmera.");
    }
  }
  return (
    <section
      className="scanner-screen"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "qr" ? "Escanear QR de ativação" : "Escanear código de barras"}
    >
      <video ref={video} autoPlay playsInline muted className="scanner-video" />
      <div className="scanner-top">
        <button onClick={close} aria-label="Voltar do leitor" autoFocus>
          <ArrowLeft />
        </button>
        <h1>{mode === "qr" ? "Ativar aparelho" : "Escanear código de barras"}</h1>
      </div>
      <p className="scanner-instruction">
        Aponte a câmera do seu celular para o<br />
        {mode === "qr" ? "QR de ativação do VM." : "código de barras do produto."}
      </p>
      {!typing && (
        <>
          <div className={"scan-target " + (ready ? "ready" : "")} aria-hidden="true">
            <span className="corner tl" />
            <span className="corner tr" />
            <span className="corner bl" />
            <span className="corner br" />
            <i />
            {!ready && <ScanLine size={38} />}
          </div>
          <p className="scanner-status" role="status">
            {error || (ready ? "Centralize o código na faixa de leitura." : "Abrindo câmera…")}
          </p>
        </>
      )}
      {typing && (
        <form
          className="scanner-manual"
          onSubmit={(e) => {
            e.preventDefault();
            if (manual.trim()) found(manual.trim());
          }}
        >
          <div>
            <h2>Digitar código</h2>
            <button type="button" aria-label="Voltar à câmera" onClick={() => setTyping(false)}>
              <X size={20} />
            </button>
          </div>
          <label>
            {mode === "qr" ? "Código de ativação" : "Código de barras"}
            <input
              aria-label={
                mode === "qr" ? "Código de ativação do aparelho" : "Código de barras do produto"
              }
              autoFocus
              autoComplete="off"
              inputMode={mode === "qr" ? "text" : "numeric"}
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="Digite ou use o leitor físico"
            />
          </label>
          <button className="primary" disabled={!manual.trim()}>
            {mode === "qr" ? "Usar código de ativação" : "Localizar produto"}
          </button>
        </form>
      )}
      <div className="scanner-controls">
        <button
          aria-label="Trocar câmera"
          disabled={typing}
          onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
        >
          <SwitchCamera />
          <span>Trocar câmera</span>
        </button>
        <button
          aria-label="Digitar código manualmente"
          aria-pressed={typing}
          onClick={() => setTyping((v) => !v)}
        >
          <Keyboard />
          <span>Digitar código</span>
        </button>
        <button
          aria-label={torch ? "Desligar lanterna" : "Ligar lanterna"}
          title={torchSupported ? "Lanterna" : "Lanterna indisponível nesta câmera"}
          disabled={!torchSupported || typing}
          aria-pressed={torch}
          onClick={() => void toggleTorch()}
        >
          {torch ? <ZapOff /> : <Zap />}
          <span>Lanterna</span>
        </button>
      </div>
    </section>
  );
}
