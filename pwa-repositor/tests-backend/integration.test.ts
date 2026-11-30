import { describe, it, expect, vi } from "vitest";
import {
  activationToken,
  vmstock,
  VmError,
  type VmLine,
  type VmPick,
} from "../../src/lib/cd/vmstock";
import {
  importDemand,
  operatorCommand,
  desiredLines,
  configurePacks,
} from "../../src/lib/cd/operations";
import { synchronize } from "../../src/lib/cd/sync.server";

const detail = (): VmPick => ({
  id: 123,
  status: "confirmed",
  separate_status: "pending",
  created_at: "2026-10-19T10:00:00Z",
  updated_at: "2026-10-19T10:00:00Z",
  location: { id: 12, name: "Forest Hill" },
});
const lines = (): VmLine[] => [
  {
    id: 41,
    pick_list_id: 123,
    quantity: 5,
    separated: false,
    separated_quantity: null,
    category: { id: 2, name: "Mercearia" },
    good: {
      id: 555,
      name: "Arroz",
      image_url: "https://images.example/arroz.png",
      barcodes: ["7891234567890"],
    },
  },
];
const actor = { id: "operator-id", name: "Matheus" };
function complete() {
  let p = importDemand(detail(), lines());
  p = operatorCommand(p, { type: "start", id: p.id }, actor);
  p = operatorCommand(p, { type: "open-box", id: p.id, boxId: "box-1" }, actor);
  p = operatorCommand(
    p,
    { type: "save", id: p.id, productId: "41", quantity: 3, by: "forged", finishProduct: false },
    actor,
  );
  p = operatorCommand(p, { type: "close-box", id: p.id, by: "forged" }, actor);
  p = operatorCommand(p, { type: "open-box", id: p.id, boxId: "box-2" }, actor);
  p = operatorCommand(
    p,
    { type: "save", id: p.id, productId: "41", quantity: 2, by: "forged" },
    actor,
  );
  p = operatorCommand(p, { type: "close-box", id: p.id, by: "forged" }, actor);
  return operatorCommand(p, { type: "finish", id: p.id }, actor);
}
function fixture() {
  let row: any = {
    id: "op",
    local_id: "182548",
    vm_id: 123,
    dados: complete(),
    original: { detail: detail(), lines: lines() },
    sync: { status: "pending", lines: {} },
    etapa: "separacao",
    pronto_em: null,
  };
  const db: any = {
    rpc: vi.fn(async () => ({ data: true, error: null })),
    from: () => {
      let patch: any;
      const q: any = {
        update: (p: any) => {
          patch = p;
          return q;
        },
        select: () => q,
        eq: () => q,
        single: async () => {
          if (patch) row = { ...row, ...structuredClone(patch) };
          return { data: structuredClone(row), error: null };
        },
        then: (resolve: any) => {
          if (patch) row = { ...row, ...patch };
          return Promise.resolve({ error: null }).then(resolve);
        },
      };
      return q;
    },
  };
  let native = detail(),
    items = lines();
  const vm: any = {
    detail: vi.fn(async () => structuredClone(native)),
    lines: vi.fn(async () => structuredClone(items)),
    start: vi.fn(async () => {
      native.separate_status = "in_separation";
    }),
    save: vi.fn(async (_p: number, id: number, _was: number, qty: number) => {
      items = items.map((l) =>
        l.id === id ? { ...l, separated: true, separated_quantity: qty } : l,
      );
    }),
    remove: vi.fn(),
    finish: vi.fn(async () => {
      native.separate_status = "separated";
    }),
  };
  return {
    db,
    vm,
    get row() {
      return row;
    },
    get native() {
      return native;
    },
    get items() {
      return items;
    },
  };
}
describe("VM contracts and packing invariants", () => {
  it("does not downgrade a completed confirmed operation during a later poll", async () => {
    const f = fixture();
    f.row.etapa = "estoque_pronto";
    f.row.sync = { status: "confirmed", vmState: "separated", finishIntent: true, lines: {} };
    const makeVm = vi.fn(() => {
      throw Error("VM must not be called");
    });
    const result = await synchronize(f.db, f.row, "revoked-token", makeVm as any);
    expect(result.sync.status).toBe("confirmed");
    expect(result.sync.vmState).toBe("separated");
    expect(makeVm).not.toHaveBeenCalled();
  });
  it("accepts QR activation only for the fixed official login URL", () => {
    const token = "fake-test-token-123";
    expect(
      activationToken(
        btoa("https://vmpay.vertitecnologia.com.br/api/v1/vmstock_app/login?access_token=" + token),
      ),
    ).toBe(token);
    expect(() => activationToken("https://evil.example/login?access_token=" + token)).toThrow();
    expect(() =>
      activationToken(
        "https://vmpay.vertitecnologia.com.br/api/v1/vmstock_app/login?access_token=" +
          token +
          "&access_token=other",
      ),
    ).toThrow();
  });
  it("sends the recovered quantity contract and never a restock request", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 201 }));
    await vmstock("fake-test-token-123", fetcher).save(123, 41, 3, 5);
    const [url, init] = fetcher.mock.calls[0] as any;
    expect(new URL(url).pathname).toBe("/api/v1/vmstock_app/pick_lists/123/items/41");
    expect(JSON.parse(init.body)).toEqual({ pick_list_item: { quantity_was: 3, quantity_new: 5 } });
    expect(init.redirect).toBe("manual");
    expect(url.toString()).not.toContain("restock");
  });
  it("uses a Workers-compatible transport and refuses redirects without forwarding credentials", async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.redirect === "error") throw new TypeError("Unsupported redirect mode");
      return new Response(null, { status: 302, headers: { Location: "https://other.example/" } });
    });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(vmstock("fake-test-token-123", fetcher).login("Operador")).rejects.toMatchObject(
        { status: 302, failure: "http" },
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(warning.mock.calls)).not.toContain("fake-test-token-123");
      expect(JSON.stringify(warning.mock.calls)).not.toContain("access_token");
    } finally {
      warning.mockRestore();
    }
  });
  it("aggregates two closed boxes, retains demand and records the authenticated closer", () => {
    const p = complete();
    expect(desiredLines(p)["41"]).toEqual({ quantity: 5, processed: true });
    expect(p.products[0].requested).toBe(5);
    expect(p.products[0].imageUrl).toBe("https://images.example/arroz.png");
    expect(p.boxes?.every((b) => b.closedBy === "Matheus" && b.closedById === actor.id)).toBe(true);
    expect(() =>
      operatorCommand(p, { type: "save", id: p.id, productId: "41", quantity: 0, by: "x" }, actor),
    ).toThrow();
  });
  it("rejects already separated demand and keeps packs out of the box plan", () => {
    expect(() => importDemand({ ...detail(), separate_status: "separated" }, lines())).toThrow();
    const p = configurePacks(importDemand(detail(), lines()), lines(), [
      { lineId: "41", via: "pack", unitsPerPack: 6, count: 1, responsible: "Ana", ready: true },
    ]);
    expect(p.products).toHaveLength(0);
    expect(desiredLines(p)["41"]).toEqual({ quantity: 6, processed: true });
  });
});
describe("resumable native synchronization without inventory adjustment", () => {
  it("keeps real VM synchronization enabled when only the truck route is local", async () => {
    const f = fixture();
    f.row.rota_local_sessao = "local-route-session";
    f.row.teste = false;
    f.row.teste_sessao = null;
    const result = await synchronize(f.db, f.row, "fixture-token", () => f.vm);
    expect(f.vm.save).toHaveBeenCalled();
    expect(f.vm.finish).toHaveBeenCalled();
    expect(result.etapa).toBe("estoque_pronto");
    expect(result.rota_local_sessao).toBe("local-route-session");
  });
  it("confirms quantities and native completion before moving to ready stock", async () => {
    const f = fixture();
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(result.etapa).toBe("estoque_pronto");
    expect(result.pronto_em).toBeTruthy();
    expect(f.vm.save).toHaveBeenCalledOnce();
    expect(f.vm.save).toHaveBeenCalledWith(123, 41, 0, 5);
    expect(f.vm.finish).toHaveBeenCalledOnce();
  });
  it("reads after a lost quantity response without sending the quantity twice", async () => {
    const f = fixture();
    const save = f.vm.save.getMockImplementation();
    f.vm.save.mockImplementationOnce(async (...args: any[]) => {
      await save(...args);
      throw new VmError(0, true);
    });
    const uncertain = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(uncertain.sync.status).toBe("uncertain");
    expect(uncertain.etapa).toBe("separacao");
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(result.etapa).toBe("estoque_pronto");
    expect(f.vm.save).toHaveBeenCalledOnce();
  });
  it("reads after a lost completion response without finalizing twice", async () => {
    const f = fixture();
    f.vm.finish.mockImplementationOnce(async () => {
      f.native.separate_status = "separated";
      throw new VmError(0, true);
    });
    const uncertain = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(uncertain.sync.finishIntent).toBe(true);
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(result.etapa).toBe("estoque_pronto");
    expect(f.vm.finish).toHaveBeenCalledOnce();
  });
  it("blocks a native quantity changed by another operator", async () => {
    const f = fixture();
    f.native.separate_status = "in_separation";
    Object.assign(f.items[0], { separated: true, separated_quantity: 2 });
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(result.sync.status).toBe("conflict");
    expect(f.vm.save).not.toHaveBeenCalled();
    expect(f.vm.finish).not.toHaveBeenCalled();
  });
  it("does not adopt a demand finalized outside this workflow", async () => {
    const f = fixture();
    f.native.separate_status = "separated";
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(result.sync.status).toBe("conflict");
    expect(result.etapa).toBe("separacao");
  });
  it("resumes a large demand in batches without re-sending acknowledged lines", async () => {
    const f = fixture();
    for (let n = 1; n < 8; n++) {
      const line = { ...lines()[0], id: 41 + n };
      f.items.push(structuredClone(line));
      f.row.original.lines.push(structuredClone(line));
      f.row.dados.products.push({ ...f.row.dados.products[0], id: String(line.id) });
      f.row.dados.entries[String(line.id)] = {
        quantity: 5,
        by: actor.name,
        at: new Date().toISOString(),
      };
      f.row.dados.boxes[0].items[String(line.id)] = 5;
    }
    const first = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(first.sync.status).toBe("pending");
    expect(f.vm.save).toHaveBeenCalledTimes(6);
    expect(f.vm.finish).not.toHaveBeenCalled();
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(f.vm.save).toHaveBeenCalledTimes(8);
    expect(f.vm.finish).toHaveBeenCalledOnce();
    expect(result.etapa).toBe("estoque_pronto");
  });
  it("removes only a quantity last acknowledged by this flow", async () => {
    const f = fixture();
    f.row.dados.status = "in_separation";
    f.row.dados.entries = {};
    f.row.dados.boxes = [{ id: "open", status: "open", items: {} }];
    f.row.sync.lines = { "41": { quantity: 5, processed: true } };
    f.row.sync.vmState = "in_separation";
    f.native.separate_status = "in_separation";
    Object.assign(f.items[0], { separated: true, separated_quantity: 5 });
    f.vm.remove.mockImplementation(async () =>
      Object.assign(f.items[0], { separated: false, separated_quantity: null }),
    );
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(f.vm.remove).toHaveBeenCalledWith(123, 41);
    expect(f.vm.finish).not.toHaveBeenCalled();
    expect(result.sync.status).toBe("confirmed");
  });
  it("stops automatic retries when VM activation has been revoked", async () => {
    const f = fixture();
    f.vm.detail.mockRejectedValueOnce(new VmError(401));
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(result.sync.status).toBe("error");
    expect(f.vm.save).not.toHaveBeenCalled();
    expect(f.vm.finish).not.toHaveBeenCalled();
  });
  it("reconciles a lost start response without claiming twice", async () => {
    const f = fixture();
    f.vm.start.mockImplementationOnce(async () => {
      f.native.separate_status = "in_separation";
      throw new VmError(0, true);
    });
    const first = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(first.sync.startIntent).toBe(true);
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(result.etapa).toBe("estoque_pronto");
    expect(f.vm.start).toHaveBeenCalledOnce();
  });
  it("does not take over a demand started in the original app, even before quantities change", async () => {
    const f = fixture();
    f.native.separate_status = "in_separation";
    const result = await synchronize(f.db, f.row, "fake", () => f.vm);
    expect(result.sync.status).toBe("conflict");
    expect(f.vm.save).not.toHaveBeenCalled();
  });
});

// Exercise the preserved real VM protocol under the earlier CD-only policy.
// The production all-simulation policy is verified in store-simulation.test.ts.
vi.mock("../../src/lib/cd/vm-write-policy", () => ({
  realVmLocation: (id: number | string) => String(id) === "182548",
  assertVmWrite: (id: number | string, simulation = false) => {
    if (simulation || String(id) !== "182548") throw Error("VM write blocked in protocol fixture");
  },
}));
