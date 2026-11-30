import { describe, it, expect } from "vitest";
import { requireCleaning, saveCleaningPhoto } from "../../src/lib/supply-cleaning.server";
import {
  cleaningManifest,
  missingCleaningTasks,
  cleaningReady,
} from "../../src/lib/supply-cleaning";
const operation = {
  id: "op-1",
  stage: "conferindo",
  unlabelled: false,
  boxes: [
    {
      code: "YC-1",
      checked: true,
      delivered: true,
      received: false,
      checkedAt: "2026-11-26T10:00:00Z",
      checkRevision: 1,
    },
  ],
};
describe("limpeza obrigatória ao finalizar abastecimento", () => {
  it("o servidor bloqueia finalização sem fotos e rejeita foto de manifesto antigo", async () => {
    let rows: any[] = [];
    const query: any = {
      select: () => query,
      eq: () => query,
      order: () => query,
      limit: async () => ({ data: rows, error: null }),
    };
    const db: any = { from: () => query };
    await expect(requireCleaning(db, "loja", "user", [operation])).rejects.toThrow(
      "Antes de finalizar",
    );
    rows = ["chao", "lixo", "prateleira"].map((tarefa) => ({
      tarefa,
      manifesto: cleaningManifest([operation]),
    }));
    await expect(requireCleaning(db, "loja", "user", [operation])).resolves.toBeUndefined();
    const photo =
      "data:image/jpeg;base64," + btoa(String.fromCharCode(255, 216, 255) + "0".repeat(120));
    await expect(
      saveCleaningPhoto(
        db,
        "user",
        { storeId: "loja", id: "id", task: "chao", photo, manifest: {} },
        [operation],
      ),
    ).rejects.toThrow("conferência mudou");
  });
  it("exige todas as caixas e uma evidência válida para cada tarefa", () => {
    expect(cleaningReady([])).toBe(false);
    expect(cleaningReady([operation])).toBe(true);
    expect(
      cleaningReady([{ ...operation, boxes: [{ ...operation.boxes[0]!, checked: false }] }]),
    ).toBe(false);
    expect(missingCleaningTasks([operation], [])).toEqual(["chao", "lixo", "prateleira"]);
    expect(
      missingCleaningTasks(
        [operation],
        [{ tarefa: "chao", manifesto: cleaningManifest([operation]) }],
      ),
    ).toEqual(["lixo", "prateleira"]);
  });
  it("não reaproveita fotos de outro pedido nem de conferência alterada", () => {
    const photos = ["chao", "lixo", "prateleira"].map((tarefa) => ({
      tarefa,
      manifesto: cleaningManifest([operation]),
    }));
    expect(missingCleaningTasks([operation], photos)).toEqual([]);
    expect(missingCleaningTasks([{ ...operation, id: "op-2" }], photos)).toHaveLength(3);
    expect(
      missingCleaningTasks(
        [{ ...operation, boxes: [{ ...operation.boxes[0]!, checkRevision: 2 }] }],
        photos,
      ),
    ).toHaveLength(3);
  });
  it("mantém as fotos válidas em reenvio após finalização parcial e ordena caixas", () => {
    const second = { ...operation, id: "op-2" };
    const photos = ["chao", "lixo", "prateleira"].map((tarefa) => ({
      tarefa,
      manifesto: cleaningManifest([operation, second]),
    }));
    expect(missingCleaningTasks([second], photos)).toEqual([]);
    const boxes = [...operation.boxes, { ...operation.boxes[0]!, code: "YC-2" }];
    expect(cleaningManifest([{ ...operation, boxes }])).toEqual(
      cleaningManifest([{ ...operation, boxes: [...boxes].reverse() }]),
    );
  });
});
