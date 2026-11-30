import { geralAuth } from "../../lib/geral-auth";
import { CDRequestError } from "./cd-request-error";
export { CDRequestError } from "./cd-request-error";
let refreshing: Promise<string> | null = null;
async function renewManagerSession(rejectedToken: string) {
  const auth = geralAuth().auth;
  const { data } = await auth.getSession();
  if (data.session?.access_token && data.session.access_token !== rejectedToken)
    return data.session.access_token;
  if (!refreshing)
    refreshing = (async () => {
      const renewed = await auth.refreshSession();
      if (renewed.error || !renewed.data.session)
        throw new CDRequestError(
          "Sua sessão expirou. Entre novamente no painel para continuar.",
          401,
        );
      return renewed.data.session.access_token;
    })().finally(() => {
      refreshing = null;
    });
  return refreshing;
}
export async function cdCall(path: string, body?: unknown) {
  const {
    data: { session },
  } = await geralAuth().auth.getSession();
  if (!session) throw Error("Entre no painel de gestão.");
  const send = (token: string) =>
    fetch("/api/pwa/gestao/" + path, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "x-youmart-pwa": "1",
        "x-youmart-geral-token": token,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  let response = await send(session.access_token);
  let result = await response.json();
  // Replay only an explicit rejection before the business handler ran.
  // A VM failure or lost write response must never cause an automatic retry.
  if (response.status === 401 && result.code === "GESTOR_SESSION_EXPIRED") {
    const token = await renewManagerSession(session.access_token);
    response = await send(token);
    result = await response.json();
  }
  if (!response.ok)
    throw new CDRequestError(
      result.error || "Não foi possível confirmar a operação.",
      response.status,
      result.preview,
    );
  return result;
}
