import type { SupabaseClient } from "@supabase/supabase-js";
export async function supplyLocationAudit(
  db: SupabaseClient,
  input: { eventId: string; storeId: string; position: unknown },
  userId: string,
  operationIds: string[],
) {
  for (const id of operationIds) {
    const bytes = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.eventId + ":" + id)),
    );
    const h = [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const eventId = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    const saved = await db
      .from("cd_abastecimento_eventos")
      .upsert(
        {
          id: eventId,
          operacao_id: id,
          usuario_id: userId,
          acao: "finalizacao-solicitada",
          dados: {
            position: input.position,
            gpsStatus: input.position ? "registrada" : "indisponível ou permissão não concedida",
            local_id: input.storeId,
            requestId: input.eventId,
          },
        },
        { onConflict: "id", ignoreDuplicates: true },
      );
    if (saved.error)
      throw Error("Não foi possível registrar a finalização. Sua conferência foi preservada.");
  }
}
