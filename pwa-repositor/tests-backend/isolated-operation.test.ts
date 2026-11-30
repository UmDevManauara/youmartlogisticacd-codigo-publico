import { describe, it, expect, vi } from "vitest";
import { equipeGeral } from "../../src/lib/geral-equipe";
import { driverBridge } from "../../src/lib/driver.server";
import { truckRoutes } from "../../src/lib/cd/truck-routes.server";
describe("paused operational integration", () => {
  it("blocks all Geral team operations before any network request", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    try {
      await expect(equipeGeral.listar("unused")).rejects.toThrow("pausada");
      await expect(equipeGeral.criar("unused", {})).rejects.toThrow("pausada");
      await expect(equipeGeral.editar("unused", {})).rejects.toThrow("pausada");
      await expect(equipeGeral.ativo("unused", "user", false)).rejects.toThrow("pausada");
      await expect(equipeGeral.senha("unused", "user", "not-a-real-password")).rejects.toThrow(
        "pausada",
      );
      await expect(driverBridge("unused", { action: "stop" })).rejects.toThrow("pausada");
      expect(await truckRoutes("2026-10-28", network)).toEqual([]);
      expect(network).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
