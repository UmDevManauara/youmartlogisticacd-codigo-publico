export const cleaningTasks = {
  chao: "Varrer o chão da loja",
  lixo: "Retirar o lixo",
  prateleira: "Limpar as prateleiras",
} as const;
export type CleaningTask = keyof typeof cleaningTasks;
type CleaningOperation = {
  id: string;
  stage: string;
  unlabelled: boolean;
  boxes: {
    code: string;
    checked: boolean;
    delivered: boolean;
    received: boolean;
    checkedAt?: string | null;
    checkRevision?: number;
  }[];
};
export function cleaningManifest(operations: CleaningOperation[]) {
  return Object.fromEntries(
    operations.map((o) => [
      o.id,
      JSON.stringify(
        o.boxes
          .map((b) => [b.code, b.checkedAt, b.checkRevision])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      ),
    ]),
  );
}
export function cleaningReady(operations: CleaningOperation[]) {
  return (
    operations.length > 0 &&
    operations.every(
      (o) =>
        !o.unlabelled &&
        o.boxes.length > 0 &&
        o.boxes.every((b) => b.checked && (b.delivered || b.received)),
    )
  );
}
export function missingCleaningTasks(
  operations: CleaningOperation[],
  photos: { tarefa: string; manifesto: Record<string, string> }[],
) {
  const manifest = cleaningManifest(operations);
  return (Object.keys(cleaningTasks) as CleaningTask[]).filter(
    (task) =>
      !photos.some(
        (p) =>
          p.tarefa === task && Object.entries(manifest).every(([id, m]) => p.manifesto[id] === m),
      ),
  );
}
