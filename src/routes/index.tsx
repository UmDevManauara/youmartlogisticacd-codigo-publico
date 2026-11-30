import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { YoumartLoader } from "@/components/youmart-loader";
import { PAPEIS_PERMITIDOS, geralAuth, papelDoUsuario } from "@/lib/geral-auth";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Entrar — Youmart Logística" },
      { name: "description", content: "Acesse o painel de logística da Youmart com a sua conta do Youmart Geral." },
      { property: "og:title", content: "Entrar — Youmart Logística" },
      { property: "og:description", content: "Acesse o painel de logística da Youmart com a sua conta do Youmart Geral." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

const permitido = (p: string | null) => Boolean(p && (PAPEIS_PERMITIDOS as readonly string[]).includes(p));

function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [loading, setLoading] = useState(false);
  const [verificando, setVerificando] = useState(true);
  const [erro, setErro] = useState("");

  useEffect(() => {
    void geralAuth().auth.getSession().then(async ({ data }) => {
      if (data.session && permitido(await papelDoUsuario(data.session.user.id))) navigate({ to: "/painel" });
      else setVerificando(false);
    });
  }, [navigate]);

  async function entrar() {
    setErro("");
    setLoading(true);
    const { data, error } = await geralAuth().auth.signInWithPassword({ email: email.trim(), password: senha });
    if (error || !data.user) {
      setLoading(false);
      setErro(/invalid/i.test(error?.message ?? "") ? "E-mail ou senha incorretos." : "Não foi possível entrar agora. Tente de novo.");
      return;
    }
    if (!permitido(await papelDoUsuario(data.user.id))) {
      await geralAuth().auth.signOut();
      setLoading(false);
      setErro("Seu usuário não tem acesso à logística. Fale com o administrador do Youmart Geral.");
      return;
    }
    navigate({ to: "/painel" });
  }

  if (loading || verificando) {
    return (
      <main className="app-aurora flex min-h-screen flex-col items-center justify-center gap-8">
        <YoumartLoader className="h-40 w-40" />
        <p className="text-sm text-muted-foreground">{loading ? "Carregando seu acesso…" : "Verificando sessão…"}</p>
      </main>
    );
  }

  return (
    <main className="app-aurora flex min-h-screen items-center justify-center p-6">
      <div className="glass w-full max-w-md rounded-3xl p-8 shadow-2xl sm:p-10">
        <div className="flex flex-col items-center gap-4 text-center">
          <YoumartLoader className="h-28 w-28" />
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">Bem-vindo</h1>
            <p className="text-sm text-muted-foreground">Entre com a sua conta do Youmart Geral</p>
          </div>
        </div>

        <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); void entrar(); }}>
          <div className="space-y-2">
            <Label htmlFor="email" className="text-xs uppercase tracking-widest text-muted-foreground">E-mail de acesso</Label>
            <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@youmart.com.br" className="h-12 rounded-xl border-border bg-white/5" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="senha" className="text-xs uppercase tracking-widest text-muted-foreground">Sua senha</Label>
            <Input id="senha" type="password" required autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="••••••••" className="h-12 rounded-xl border-border bg-white/5" />
          </div>
          {erro && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{erro}</p>}
          <Button type="submit" className="h-12 w-full rounded-xl text-sm font-semibold tracking-wide">Acessar sistema</Button>
        </form>

        <p className="mt-8 text-center text-xs text-muted-foreground">Mesmo usuário e senha do Youmart Geral</p>
      </div>
    </main>
  );
}
