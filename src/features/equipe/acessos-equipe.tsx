import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Eye,
  EyeOff,
  KeyRound,
  MapPinned,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  Truck,
  UserCheck,
  UserX,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  alterarAtivo,
  criarAcesso,
  editarAcesso,
  listarEquipe,
  redefinirSenha,
  type MembroEquipe,
} from "@/lib/equipe.functions";
import {
  NOME_PERFIL,
  PERFIS_OPERACAO,
  criarSchema,
  editarSchema,
  senhaNovaSchema,
  type PerfilOperacao,
} from "@/lib/equipe-validacao";
import { cn } from "@/lib/utils";
import { AppsPwaDialog } from "./apps-pwa-dialog";

type Modal =
  | { tipo: "novo"; perfil: PerfilOperacao }
  | { tipo: "editar"; m: MembroEquipe }
  | { tipo: "senha"; m: MembroEquipe }
  | { tipo: "ativo"; m: MembroEquipe }
  | null;
const AREAS: {
  perfil: PerfilOperacao;
  titulo: string;
  descricao: string;
  novo: string;
  Icone: LucideIcon;
}[] = [
  {
    perfil: "separador",
    titulo: "Equipe do CD",
    descricao: "Separação, montagem e fechamento das caixas.",
    novo: "Novo separador",
    Icone: PackageCheck,
  },
  {
    perfil: "motorista",
    titulo: "Equipe das Rotas",
    descricao: "Motoristas responsáveis pela conferência, transporte e entrega das cargas.",
    novo: "Novo caminhão / motorista",
    Icone: Truck,
  },
  {
    perfil: "repositor",
    titulo: "Equipe Visitas e Abastecimento",
    descricao: "Colaboradores que realizam visitas, conferem e abastecem as lojas.",
    novo: "Novo colaborador",
    Icone: MapPinned,
  },
];

function msg(e: unknown) {
  const t = e instanceof Error ? e.message : String(e);
  try {
    const j = JSON.parse(t);
    if (Array.isArray(j)) return j[0]?.message ?? t;
  } catch {
    /* texto comum */
  }
  return t;
}
function CampoSenha({
  id,
  valor,
  onChange,
}: {
  id: string;
  valor: string;
  onChange: (v: string) => void;
}) {
  const [ver, setVer] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={ver ? "text" : "password"}
        autoComplete="new-password"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        className="pr-10"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={ver ? "Ocultar senha" : "Mostrar senha"}
        onClick={() => setVer((v) => !v)}
        className="absolute right-0 top-0 h-full text-muted-foreground"
      >
        {ver ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </Button>
    </div>
  );
}

export function AcessosEquipe() {
  const listar = useServerFn(listarEquipe),
    fnCriar = useServerFn(criarAcesso),
    fnEditar = useServerFn(editarAcesso),
    fnAtivo = useServerFn(alterarAtivo),
    fnSenha = useServerFn(redefinirSenha);
  const [lista, setLista] = useState<MembroEquipe[] | null>(null);
  const [erroLista, setErroLista] = useState(""),
    [busca, setBusca] = useState(""),
    [modal, setModal] = useState<Modal>(null);
  const [nome, setNome] = useState(""),
    [email, setEmail] = useState(""),
    [senha, setSenha] = useState(""),
    [senha2, setSenha2] = useState(""),
    [telefone, setTelefone] = useState(""),
    [placa, setPlaca] = useState(""),
    [modelo, setModelo] = useState("");
  const [perfil, setPerfil] = useState<PerfilOperacao>("separador"),
    [erro, setErro] = useState(""),
    [salvando, setSalvando] = useState(false);
  const enviando = useRef(false);
  const fechar = () => {
    if (enviando.current) return;
    setModal(null);
    setSenha("");
    setSenha2("");
    setErro("");
  };
  const carregar = async () => {
    try {
      setErroLista("");
      setLista(await listar());
    } catch (e) {
      setErroLista(msg(e));
      setLista([]);
    }
  };
  useEffect(() => {
    void carregar();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const abrir = (m: Modal) => {
    setErro("");
    setSenha("");
    setSenha2("");
    if (m && m.tipo !== "novo") {
      setNome(m.m.nome);
      setPerfil(m.m.perfil);
      setEmail(m.m.email);
      setTelefone(m.m.telefone);
      setPlaca(m.m.placa);
      setModelo(m.m.modelo);
    } else {
      setNome("");
      setEmail("");
      setPerfil(m?.perfil ?? "separador");
      setTelefone("");
      setPlaca("");
      setModelo("");
    }
    setModal(m);
  };
  const filtrada = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (lista ?? []).filter(
      (m) => !q || m.nome.toLowerCase().includes(q) || m.email.includes(q),
    );
  }, [lista, busca]);
  const salvar = async () => {
    if (!modal || enviando.current) return;
    enviando.current = true;
    setErro("");
    try {
      if (modal.tipo === "novo") {
        const r = criarSchema.safeParse({ nome, email, senha, perfil, telefone, placa, modelo });
        if (!r.success) return setErro(r.error.issues[0]?.message ?? "Dados inválidos");
        setSalvando(true);
        await fnCriar({ data: r.data });
      } else if (modal.tipo === "editar") {
        const r = editarSchema.safeParse({
          userId: modal.m.userId,
          nome,
          perfil,
          telefone,
          placa,
          modelo,
        });
        if (!r.success) return setErro(r.error.issues[0]?.message ?? "Dados inválidos");
        setSalvando(true);
        await fnEditar({ data: r.data });
      } else if (modal.tipo === "senha") {
        const r = senhaNovaSchema.safeParse({ userId: modal.m.userId, senha });
        if (!r.success) return setErro(r.error.issues[0]?.message ?? "Dados inválidos");
        if (senha !== senha2) return setErro("As senhas não conferem.");
        setSalvando(true);
        await fnSenha({ data: r.data });
      } else {
        setSalvando(true);
        await fnAtivo({ data: { userId: modal.m.userId, ativo: !modal.m.ativo } });
      }
      setModal(null);
      setSenha("");
      setSenha2("");
      await carregar();
    } catch (e) {
      setErro(msg(e));
    } finally {
      enviando.current = false;
      setSalvando(false);
    }
  };
  const titulo =
    modal?.tipo === "novo"
      ? `Novo acesso · ${NOME_PERFIL[perfil]}`
      : modal?.tipo === "editar"
        ? "Editar acesso"
        : modal?.tipo === "senha"
          ? "Definir nova senha"
          : modal?.tipo === "ativo"
            ? modal.m.ativo
              ? "Desativar acesso"
              : "Reativar acesso"
            : "";

  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">Modo de testes: estes acessos, senhas e caminhões pertencem somente ao Logística. Não alteram o Youmart Geral.</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome ou email"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-9 rounded-xl pl-9"
          />
        </div>
        <p className="hidden text-xs text-muted-foreground sm:block">
          {lista ? `${lista.filter((m) => m.ativo).length} ativos · ${lista.length} no total` : ""}
        </p>
        <div className="ml-auto">
          <AppsPwaDialog />
        </div>
      </div>
      {erroLista && (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {erroLista}
        </p>
      )}
      {lista === null ? (
        <div className="panel-card rounded-2xl px-4 py-10 text-center text-sm text-muted-foreground">
          Carregando…
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          {AREAS.map(({ perfil: perfilArea, titulo: tituloArea, descricao, novo, Icone }) => {
            const membros = filtrada.filter((m) => m.perfil === perfilArea),
              ativos = lista.filter((m) => m.perfil === perfilArea && m.ativo).length;
            return (
              <section
                key={perfilArea}
                className="panel-card flex min-h-64 flex-col overflow-hidden rounded-2xl"
              >
                <header className="border-b border-border p-4">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                      <Icone className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-sm font-semibold">{tituloArea}</h2>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {descricao}
                      </p>
                    </div>
                    <Badge variant="secondary" className="shrink-0 rounded-full font-normal">
                      {ativos} {ativos === 1 ? "ativo" : "ativos"}
                    </Badge>
                  </div>
                  <Button
                    onClick={() => abrir({ tipo: "novo", perfil: perfilArea })}
                    variant="outline"
                    className="mt-3 h-9 w-full gap-1.5 rounded-xl"
                  >
                    <Plus className="size-4" />
                    {novo}
                  </Button>
                </header>
                {membros.length === 0 ? (
                  <p className="m-auto px-4 py-8 text-center text-sm text-muted-foreground">
                    {busca
                      ? "Nenhum acesso encontrado nesta equipe."
                      : "Nenhum acesso cadastrado nesta equipe."}
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {membros.map((m) => (
                      <li key={m.userId} className={cn("px-4 py-3", !m.ativo && "opacity-60")}>
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{m.nome}</p>
                            <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                            {m.perfil === "motorista" && (
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {m.placa}
                                {m.modelo ? ` · ${m.modelo}` : ""}
                              </p>
                            )}
                          </div>
                          <span
                            className={cn(
                              "mt-1 flex shrink-0 items-center gap-1.5 text-xs",
                              m.ativo ? "text-foreground" : "text-muted-foreground",
                            )}
                          >
                            <span
                              className={cn(
                                "size-1.5 rounded-full",
                                m.ativo ? "bg-primary" : "bg-muted-foreground",
                              )}
                            />
                            {m.ativo ? "Ativo" : "Inativo"}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center">
                          <span className="text-xs text-muted-foreground">
                            Desde {new Date(m.criadoEm).toLocaleDateString("pt-BR")}
                          </span>
                          <div className="ml-auto flex gap-0.5">
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Editar"
                              aria-label={`Editar ${m.nome}`}
                              onClick={() => abrir({ tipo: "editar", m })}
                              className="size-8"
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Nova senha"
                              aria-label={`Definir nova senha de ${m.nome}`}
                              onClick={() => abrir({ tipo: "senha", m })}
                              className="size-8"
                            >
                              <KeyRound className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title={m.ativo ? "Desativar" : "Reativar"}
                              aria-label={`${m.ativo ? "Desativar" : "Reativar"} ${m.nome}`}
                              onClick={() => abrir({ tipo: "ativo", m })}
                              className="size-8"
                            >
                              {m.ativo ? (
                                <UserX className="size-4" />
                              ) : (
                                <UserCheck className="size-4" />
                              )}
                            </Button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
      <Dialog
        open={!!modal}
        onOpenChange={(o) => {
          if (!o) fechar();
        }}
      >
        <DialogContent className="theme-light bg-background text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            {modal && modal.tipo !== "novo" && (
              <DialogDescription>
                {modal.m.nome} · {modal.m.email}
              </DialogDescription>
            )}
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void salvar();
            }}
          >
            {(modal?.tipo === "novo" || modal?.tipo === "editar") && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="eq-nome">Nome</Label>
                  <Input
                    id="eq-nome"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    maxLength={100}
                  />
                </div>
                {modal.tipo === "novo" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="eq-email">Email</Label>
                    <Input
                      id="eq-email"
                      type="email"
                      autoComplete="off"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      maxLength={255}
                    />
                  </div>
                )}
                {modal.tipo === "novo" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="eq-senha">Senha inicial</Label>
                    <CampoSenha id="eq-senha" valor={senha} onChange={setSenha} />
                    <p className="text-xs text-muted-foreground">
                      Mínimo 8 caracteres, com letras e números. Entregue pessoalmente.
                    </p>
                  </div>
                )}
                {perfil !== "separador" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="eq-telefone">Telefone</Label>
                    <Input
                      id="eq-telefone"
                      inputMode="tel"
                      value={telefone}
                      onChange={(e) => setTelefone(e.target.value)}
                      maxLength={20}
                    />
                  </div>
                )}
                {perfil === "motorista" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="eq-placa">Placa</Label>
                      <Input
                        id="eq-placa"
                        value={placa}
                        onChange={(e) => setPlaca(e.target.value.toUpperCase())}
                        maxLength={10}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="eq-modelo">Modelo</Label>
                      <Input
                        id="eq-modelo"
                        value={modelo}
                        onChange={(e) => setModelo(e.target.value)}
                        maxLength={100}
                      />
                    </div>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label>Equipe e perfil de acesso</Label>
                  <Select
                    value={perfil}
                    disabled={modal.tipo === "editar"}
                    onValueChange={(v) => setPerfil(v as PerfilOperacao)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="theme-light">
                      {PERFIS_OPERACAO.map((p) => (
                        <SelectItem key={p} value={p}>
                          {NOME_PERFIL[p]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {modal.tipo === "editar" && (
                    <p className="text-xs text-muted-foreground">
                      O perfil permanece vinculado à equipe de origem.
                    </p>
                  )}
                </div>
              </>
            )}
            {modal?.tipo === "senha" && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="eq-s1">Nova senha</Label>
                  <CampoSenha id="eq-s1" valor={senha} onChange={setSenha} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="eq-s2">Confirmar nova senha</Label>
                  <CampoSenha id="eq-s2" valor={senha2} onChange={setSenha2} />
                </div>
              </>
            )}
            {modal?.tipo === "ativo" && (
              <p className="text-sm text-muted-foreground">
                {modal.m.ativo
                  ? "A pessoa não conseguirá mais entrar. O cadastro e o histórico são mantidos e o acesso pode ser reativado depois."
                  : "A pessoa voltará a entrar com a senha atual."}
              </p>
            )}
            {erro && <p className="text-sm text-destructive">{erro}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" disabled={salvando} onClick={fechar}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={salvando}
                variant={modal?.tipo === "ativo" && modal.m.ativo ? "destructive" : "default"}
              >
                {salvando
                  ? "Salvando…"
                  : modal?.tipo === "ativo"
                    ? modal.m.ativo
                      ? "Desativar"
                      : "Reativar"
                    : "Salvar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
