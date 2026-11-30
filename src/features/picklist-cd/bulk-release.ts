export type ReleaseItem = {
  id: number;
  location: { name: string };
  operation: { id: string; revisao: number; data_rota: string } | null;
};
export type ReleaseCommand = {
  operationId: string;
  commandId: string;
  revision: number;
  action: "liberar";
  released: true;
};
/** Reuse the exact command on an explicit retry, including its original revision.
 * Stop on failure: completed items remain released; unconfirmed items stay selected. */
export async function releasePicklists(
  items: ReleaseItem[],
  device: string,
  call: (path: string, body: unknown) => Promise<any>,
  commands: Map<number, ReleaseCommand>,
  date: string,
  onProgress: (done: number,id:number,result:any,command:ReleaseCommand) => void = () => {},
) {
  const completed: number[] = [];
  for (const item of items) {
    try {
      let command = commands.get(item.id);
      if (!command) {
        const op = item.operation || {
          id: (await call("import", { device, vmId: item.id, date, route: "" })).id,
          revisao: 0,
        };
        command = {
          operationId: op.id,
          commandId: crypto.randomUUID(),
          revision: op.revisao,
          action: "liberar",
          released: true,
        };
        commands.set(item.id, command);
      }
      const result=await call("command", command);
      completed.push(item.id);
      onProgress(completed.length,item.id,result,command);
    } catch (error) {
      return {
        completed,
        error: `${item.location.name}: ${error instanceof Error ? error.message : "Não foi possível confirmar o envio."}`,
      };
    }
  }
  return { completed, error: null };
}
