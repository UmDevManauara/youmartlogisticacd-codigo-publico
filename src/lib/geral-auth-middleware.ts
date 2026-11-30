import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { GERAL_ANON_KEY, GERAL_URL, PAPEIS_PERMITIDOS, geralAuth } from "./geral-auth";

/** Exige um usuário do Youmart Geral com papel de gestão.
 *  O navegador envia o token em um cabeçalho próprio; o servidor revalida no Youmart Geral. */
export const exigirGestor = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    const { data } = await geralAuth().auth.getSession();
    const token = data.session?.access_token;
    return next({ headers: token ? { "x-youmart-geral-token": token } : {} });
  })
  .server(async ({ next }) => {
    const token = getRequest()?.headers.get("x-youmart-geral-token") ?? "";
    if (token.split(".").length !== 3) throw new Error("Não autorizado: faça login novamente.");
    const cab = { apikey: GERAL_ANON_KEY, Authorization: `Bearer ${token}` };
    const u = await fetch(`${GERAL_URL}/auth/v1/user`, { headers: cab });
    if (!u.ok) throw new Error("Não autorizado: faça login novamente.");
    const user = (await u.json()) as { id?: string; email?: string };
    if (!user.id) throw new Error("Não autorizado: faça login novamente.");
    const r = await fetch(
      `${GERAL_URL}/rest/v1/user_roles?select=role&user_id=eq.${encodeURIComponent(user.id)}`,
      { headers: cab },
    );
    const papeis = r.ok ? ((await r.json()) as { role: string }[]).map((x) => x.role) : [];
    if (!papeis.some((p) => (PAPEIS_PERMITIDOS as readonly string[]).includes(p)))
      throw new Error("Acesso negado: seu usuário não tem permissão para a logística.");
    return next({
      context: { gestorId: user.id, gestorEmail: user.email ?? null, geralToken: token },
    });
  });
