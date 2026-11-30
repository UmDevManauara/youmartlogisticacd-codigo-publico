import { describe, expect, it } from "vitest";
import { demandClient } from "../../src/lib/cd/vm-demand.server";

function fixture(mode = "same") {
  const calls: string[] = [];
  const installations = [
    { id: 20, machine_id: 30, location_id: 10, removed_at: null },
    {
      id: 21,
      machine_id: 31,
      location_id: 10,
      removed_at: mode === "single" ? "2026-10-01" : null,
    },
    { id: 22, machine_id: 32, location_id: 99, removed_at: null },
  ];
  const fetcher = (async (url, init) => {
    expect(init?.method).toBe("GET");
    const path = new URL(String(url)).pathname;
    calls.push(path);
    if (path.endsWith("/installations")) return Response.json(installations);
    if (/\/machines\/\d+$/.test(path)) {
      const id = Number(path.split("/").at(-1));
      return Response.json({ id, asset_number: id === 31 ? "App - Loja" : "03" });
    }
    const second = path.includes("/installations/21");
    if (path.endsWith("/current_planogram")) {
      if (mode === "failure" && second) return new Response(null, { status: 503 });
      return Response.json({
        id: second && mode === "different" ? 101 : 100,
        items: [
          {
            id: 1,
            good_id: 1,
            type: "Coil",
            status: "active",
            par_level: 10,
            current_balance: second && mode === "contents" ? 4 : 5,
          },
        ],
      });
    }
    const i = installations.find((i) => path.endsWith(`/installations/${i.id}`))!;
    return Response.json({
      ...i,
      location_id: mode === "mismatch" && second ? 99 : i.location_id,
      virtual_equipment: second,
    });
  }) as typeof fetch;
  return { client: demandClient("fake", fetcher), calls };
}

describe("automatic installation selection", () => {
  it("prefers virtual only after confirming equivalent planograms and valid location links", async () => {
    const f = fixture();
    const r = await f.client.resolveLocation(10);
    expect(r.selectedId).toBe(21);
    expect(r.reason).toBe("same_planogram");
    expect(r.candidates.map((i) => i.label)).toEqual(["03", "App - Loja"]);
    expect(f.calls.some((p) => p.includes("/installations/22"))).toBe(false);
  });
  it("uses the sole active installation and ignores removed installations", async () => {
    const f = fixture("single"),
      r = await f.client.resolveLocation(10);
    expect(r.selectedId).toBe(20);
    expect(r.reason).toBe("single");
    expect(f.calls.some((p) => p.endsWith("/current_planogram"))).toBe(false);
  });
  it.each(["different", "contents"])(
    "requires manual choice for differing planogram IDs or contents: %s",
    async (mode) => {
      const r = await fixture(mode).client.resolveLocation(10);
      expect(r.selectedId).toBeNull();
      expect(r.reason).toBe("different_planograms");
    },
  );
  it.each(["failure", "mismatch"])(
    "never guesses after a failed read or inconsistent location: %s",
    async (mode) => {
      const r = await fixture(mode).client.resolveLocation(10);
      expect(r.selectedId).toBeNull();
      expect(r.reason).toBe("unconfirmed");
    },
  );
  it("refuses locations with no active installations", async () => {
    await expect(fixture().client.resolveLocation(404)).rejects.toThrow("instalação ativa");
  });
});
