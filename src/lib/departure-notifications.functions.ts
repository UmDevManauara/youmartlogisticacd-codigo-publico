import { createServerFn } from "@tanstack/react-start";
import { exigirGestor } from "./geral-auth-middleware";
import { operationalDb } from "./local-operation.server";

export type DepartureNotification = {
  id: string;
  sessionId: string;
  route: string | null;
  date: string;
  driver: string;
  requestedAt: string;
  notifiedAt: string;
  attempts: number;
  reason: string;
  manifest: {
    id: string;
    loja: string;
    pronta: boolean;
    previstas: string[];
    coletadas: string[];
  }[];
};
export const listarSolicitacoesSaida = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .handler(async () => {
    const db = await operationalDb();
    const { data, error } = await db.rpc("cd_motorista_saidas_pendentes");
    if (error) throw Error("Não foi possível consultar os pedidos de liberação dos motoristas.");
    return (data || []) as DepartureNotification[];
  });
