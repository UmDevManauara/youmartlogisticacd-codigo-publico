import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleaningManifest, cleaningTasks, missingCleaningTasks } from "./supply-cleaning";
export const cleaningPhotoInput = z.object({
  storeId: z.string().uuid(),
  id: z.string().uuid(),
  task: z.enum(["chao", "lixo", "prateleira"]),
  manifest: z.record(z.string().uuid(), z.string().max(100000)),
  photo: z
    .string()
    .max(4200000)
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/),
});
type Operations = Parameters<typeof cleaningManifest>[0];
export async function cleaningPhotos(db: SupabaseClient, storeId: string, userId: string) {
  const r = await db
    .from("cd_abastecimento_limpeza_fotos")
    .select("id,tarefa,manifesto,arquivo,criado_em")
    .eq("local_id", storeId)
    .eq("usuario_id", userId)
    .order("criado_em", { ascending: false })
    .limit(300);
  if (r.error) throw Error("Não foi possível consultar as fotos da limpeza. Tente novamente.");
  return r.data || [];
}
export async function requireCleaning(
  db: SupabaseClient,
  storeId: string,
  userId: string,
  operations: Operations,
) {
  const missing = missingCleaningTasks(operations, await cleaningPhotos(db, storeId, userId));
  if (missing.length)
    throw Error(
      "Antes de finalizar, fotografe: " + missing.map((t) => cleaningTasks[t]).join(", ") + ".",
    );
}
export async function saveCleaningPhoto(
  db: SupabaseClient,
  userId: string,
  input: z.infer<typeof cleaningPhotoInput>,
  operations: Operations,
) {
  const bytes = Uint8Array.from(atob(input.photo.split(",")[1]!), (c) => c.charCodeAt(0));
  if (
    bytes.length < 100 ||
    bytes.length > 3145728 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes[2] !== 255
  )
    throw Error("Foto inválida. Tire uma nova foto.");
  const manifest = cleaningManifest(operations);
  if (
    Object.keys(input.manifest).length !== Object.keys(manifest).length ||
    Object.entries(manifest).some(([id, m]) => input.manifest[id] !== m)
  )
    throw Error(
      "A conferência mudou. Volte às caixas e atualize a loja antes de registrar a limpeza.",
    );
  const existing = await db
    .from("cd_abastecimento_limpeza_fotos")
    .select("id,local_id,usuario_id,tarefa,manifesto")
    .eq("id", input.id)
    .maybeSingle();
  if (existing.error) throw Error("Não foi possível verificar o envio da foto.");
  if (existing.data) {
    const old = existing.data;
    if (
      old.local_id !== input.storeId ||
      old.usuario_id !== userId ||
      old.tarefa !== input.task ||
      Object.keys(old.manifesto).length !== Object.keys(manifest).length ||
      Object.entries(manifest).some(([id, m]) => old.manifesto[id] !== m)
    )
      throw Error("A conferência mudou. Atualize a loja e tire uma nova foto.");
    return { id: input.id };
  }
  const path = `${userId}/${input.storeId}/${input.id}.jpg`;
  const upload = await db.storage
    .from("cd-supply-cleaning")
    .upload(path, bytes, { contentType: "image/jpeg", upsert: true });
  if (upload.error) throw Error("Não foi possível enviar a foto. Ela continua salva no aparelho.");
  const saved = await db
    .from("cd_abastecimento_limpeza_fotos")
    .insert({
      id: input.id,
      local_id: input.storeId,
      usuario_id: userId,
      tarefa: input.task,
      operacoes: operations.map((o) => o.id),
      manifesto: manifest,
      arquivo: path,
    });
  if (saved.error && saved.error.code !== "23505")
    throw Error("A foto foi enviada, mas falta confirmar o registro. Tente novamente.");
  return { id: input.id };
}
