import { registrarErro } from "./erros.functions";

/** Envia erros de tela (navegador) para o banco. Só erros, nada de navegação. */

const KEY_NOME = "youmart-contagem-operador";
const KEY_ULTIMO = "youmart-contagem-ultimo";

const recentes = new Map<string, number>();
const JANELA_MS = 30_000;

function textoDoErro(erro: unknown): { mensagem: string; stack: string | null } {
  if (erro instanceof Error) {
    return { mensagem: `${erro.name}: ${erro.message}`, stack: erro.stack ?? null };
  }
  if (typeof erro === "string") return { mensagem: erro, stack: null };
  try {
    return { mensagem: JSON.stringify(erro) ?? String(erro), stack: null };
  } catch {
    return { mensagem: String(erro), stack: null };
  }
}

export function enviarErro(erro: unknown, extra?: { apelido?: string | null }) {
  if (typeof window === "undefined") return;
  const { mensagem, stack } = textoDoErro(erro);
  if (!mensagem) return;

  const agora = Date.now();
  const anterior = recentes.get(mensagem);
  if (anterior && agora - anterior < JANELA_MS) return;
  recentes.set(mensagem, agora);

  let apelido = extra?.apelido ?? null;
  let codigo: string | null = null;
  try {
    apelido = apelido || localStorage.getItem(KEY_NOME);
    codigo = localStorage.getItem(KEY_ULTIMO);
  } catch {
    /* armazenamento bloqueado */
  }

  void registrarErro({
    data: {
      mensagem: mensagem.slice(0, 2000),
      stack: stack ? stack.slice(0, 8000) : null,
      rota: `${window.location.pathname}${window.location.search}`.slice(0, 300),
      apelido,
      codigo,
      userAgent: navigator.userAgent.slice(0, 500),
      versao: document.querySelector('meta[name="app-versao"]')?.getAttribute("content") ?? null,
    },
  }).catch(() => {
    /* sem rede: não insistir */
  });
}

let instalado = false;

export function instalarCapturaDeErros() {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  window.addEventListener("error", (evento) => {
    enviarErro(evento.error ?? evento.message);
  });
  window.addEventListener("unhandledrejection", (evento) => {
    enviarErro(evento.reason);
  });
}
