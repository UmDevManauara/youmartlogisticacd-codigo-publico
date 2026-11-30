import { describe, expect, it, vi } from "vitest";
import { demandClient, suggestDemand, planSchema } from "../../src/lib/cd/vm-demand.server";

const plan = () => ({
  id: 10,
  items: [
    { id: 41, good_id: 501, type: "Coil", status: "active", par_level: 12, current_balance: 5 },
    { id: 42, good_id: 502, type: "Coil", status: "active", par_level: 8, current_balance: -2 },
  ],
});
const products = () => [
  { id: 501, name: "Produto A", supply_category_id: 3 },
  { id: 502, name: "Produto B", supply_category_id: 3 },
];
function fixture() {
  let existing: unknown[] = [],
    posts = 0,
    changed = false;
  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (init?.method === "POST") {
      posts++;
      return Response.json({ id: 99 }, { status: 201 });
    }
    if (path.endsWith("/current_planogram")) {
      const p = plan();
      if (changed) p.items[0].current_balance = 4;
      return Response.json(p);
    }
    if (path === "/api/v1/machines/30") return Response.json({ distribution_center_id: null });
    if (path.endsWith("/products")) return Response.json(products());
    if (path.endsWith("/fractionable_products")) return Response.json([]);
    if (path.endsWith("/pick_lists")) return Response.json(existing);
    return Response.json({ id: 20, machine_id: 30, location_id: 182548, removed_at: null });
  });
  return {
    client: demandClient("fake-secret-do-not-expose", fetcher),
    fetcher,
    get posts() {
      return posts;
    },
    setExisting: (value: unknown[]) => {
      existing = value;
    },
    change: () => {
      changed = true;
    },
  };
}
describe("Real demand creation boundaries", () => {
  it("accepts VM VirtualCoil entries without balance without turning them into stock suggestions", async () => {
    const f = fixture();
    const fetcher: typeof fetch = async (url, init) => {
      if (new URL(String(url)).pathname.endsWith("/current_planogram"))
        return Response.json({
          ...plan(),
          items: [
            ...plan().items,
            {
              id: 248367390,
              good_id: 48410917,
              type: "VirtualCoil",
              status: "active",
              par_level: null,
              alternative_only: false,
            },
          ],
        });
      return f.fetcher(url, init);
    };
    const preview = await demandClient("fixture", fetcher).preview(30, 20, 3);
    expect(preview.lines.map((l) => [l.id, l.balance, l.quantity])).toEqual([
      [42, 0, 8],
      [41, 5, 7],
    ]);
    expect(f.posts).toBe(0);
    expect(
      planSchema.safeParse({
        ...plan(),
        items: [{ ...plan().items[0], current_balance: undefined }],
      }).success,
    ).toBe(false);
  });
  it("records invalid batch response fields without leaking upstream values or blocking other stores", async () => {
    const f = fixture();
    const report = vi.fn().mockRejectedValue(Error("Diagnostic unavailable"));
    const fetcher: typeof fetch = async (url, init) => {
      if (new URL(String(url)).pathname.endsWith("/current_planogram"))
        return Response.json({
          ...plan(),
          items: [{ ...plan().items[0], current_balance: "private-invalid-value" }],
        });
      return f.fetcher(url, init);
    };
    const c = demandClient(
      "hidden-secret",
      fetcher,
      {
        options: async () => ({
          asOf: new Date().toISOString(),
          installations: [{ id: 20, machineId: 30, locationId: 10, name: "Loja", place: "" }],
          categories: [{ id: 3, name: "Mercearia" }],
        }),
        resolveLocation: async () => null,
        plan: async () => null,
      },
      report,
    );
    const result = await c.searchBatch([{ locationId: 10, categoryId: 3 }]);
    expect(result.results[0]?.error).toContain("dados incompatíveis");
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 10,
        failure: "invalid-response",
        fields: "items.0.current_balance:invalid_type",
      }),
    );
    expect(JSON.stringify(report.mock.calls)).not.toContain("private-invalid-value");
    expect(JSON.stringify(result)).not.toContain("hidden-secret");
    expect(f.posts).toBe(0);
  });
  it("keeps repeated store/category previews separate by order key", async () => {
    const f = fixture();
    const client = demandClient("fixture", f.fetcher, {
      options: async () => ({
        asOf: new Date().toISOString(),
        installations: [{ id: 20, machineId: 30, locationId: 10, name: "Loja", place: "" }],
        categories: [{ id: 3, name: "Mercearia" }],
      }),
      resolveLocation: async () => null,
      plan: async () => null,
    });
    const result = await client.searchBatch([
      { locationId: 10, categoryId: 3, key: "order-a" },
      { locationId: 10, categoryId: 3, key: "order-b" },
    ]);
    expect(result.results.map((r) => r.key)).toEqual(["order-a", "order-b"]);
    expect(result.results.every((r) => r.preview)).toBe(true);
    expect(f.posts).toBe(0);
  });
  it("recovers a known request tag through reads without creating another VM order", async () => {
    const f = fixture(),
      requestId = crypto.randomUUID();
    f.setExisting([
      { id: 77, status: "confirmed", supply_category_id: 3, notes: `Youmart demanda ${requestId}` },
    ]);
    await expect(
      f.client.findRequest({ machineId: 30, installationId: 20, categoryId: 3, requestId }),
    ).resolves.toEqual({ id: 77, recovered: true });
    expect(f.posts).toBe(0);
  });
  it("permits an additional same-category order only with explicit consent", async () => {
    const f = fixture();
    const preview = await f.client.preview(30, 20, 3);
    f.setExisting([
      { id: 88, status: "confirmed", supply_category_id: 3, notes: "existing-order" },
    ]);
    await expect(
      f.client.create({
        ...preview,
        requestId: crypto.randomUUID(),
        lines: [{ id: 41, quantity: 6 }],
      }),
    ).rejects.toThrow("Já existe");
    expect(f.posts).toBe(0);
    await expect(
      f.client.create({
        ...preview,
        allowAdditional: true,
        requestId: crypto.randomUUID(),
        lines: [{ id: 41, quantity: 6 }],
      }),
    ).resolves.toMatchObject({ id: 99 });
    expect(f.posts).toBe(1);
  });
  it("keeps a deleted product visible as an exclusion without replenishing it", async () => {
    const f = fixture();
    const fetcher = (async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/products")) return Response.json([products()[1]]);
      if (path.endsWith("/products/501"))
        return Response.json({
          id: 501,
          name: "Produto excluído",
          supply_category_id: 3,
          deleted_at: "2026-10-01T00:00:00Z",
        });
      if (path.endsWith("/fractionable_products/501")) return new Response(null, { status: 404 });
      return f.fetcher(url, init);
    }) as typeof fetch;
    const p = await demandClient("fake", fetcher).preview(30, 20, 3);
    expect(p.lines.map((l) => l.id)).toEqual([42]);
    expect(p.excluded).toEqual([
      { name: "Produto excluído", reason: "Produto excluído no cadastro do VM" },
    ]);
  });
  it("loads omitted products by ID before filtering category without guessing from the name", async () => {
    const f = fixture(),
      details: number[] = [];
    const fetcher = (async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/products")) return Response.json([]);
      const match = path.match(/\/products\/(\d+)$/);
      if (match) {
        const id = Number(match[1]);
        details.push(id);
        return Response.json({
          id,
          name: id === 501 ? "Produto A (Desativar)" : "Outra categoria",
          supply_category_id: id === 501 ? 3 : 4,
        });
      }
      if (/\/fractionable_products\/\d+$/.test(path)) return new Response(null, { status: 404 });
      return f.fetcher(url, init);
    }) as typeof fetch;
    const p = await demandClient("fake", fetcher).preview(30, 20, 3);
    expect(details.sort()).toEqual([501, 502]);
    expect(p.lines.map((l) => [l.id, l.quantity, l.name])).toEqual([
      [41, 7, "Produto A (Desativar)"],
    ]);
  });
  it("also checks fractional details for omitted products", async () => {
    const f = fixture();
    const fetcher = (async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/products")) return Response.json([products()[0]]);
      if (path.endsWith("/products/502")) return new Response(null, { status: 404 });
      if (path.endsWith("/fractionable_products/502"))
        return Response.json({ id: 502, name: "Por peso", supply_category_id: 3 });
      return f.fetcher(url, init);
    }) as typeof fetch;
    const p = await demandClient("fake", fetcher).preview(30, 20, 3);
    expect(p.lines.map((l) => l.id)).toEqual([41]);
    expect(p.excluded).toEqual([{ name: "Por peso", reason: "Produto fracionável" }]);
  });
  it("blocks rather than hiding a product missing from both detail endpoints", async () => {
    const f = fixture();
    const fetcher = (async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/products")) return Response.json([products()[0]]);
      if (/\/(?:products|fractionable_products)\/502$/.test(path))
        return new Response(null, { status: 404 });
      return f.fetcher(url, init);
    }) as typeof fetch;
    await expect(demandClient("fake", fetcher).preview(30, 20, 3)).rejects.toThrow(
      "produto VM #502",
    );
    expect(f.posts).toBe(0);
  });
  it("retries an interrupted GET once without exposing fetch error credentials", async () => {
    const f = fixture();
    let reads = 0;
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fetcher = (async (url, init) => {
        if (new URL(String(url)).pathname.endsWith("/products") && ++reads === 1)
          throw new TypeError("Failed https://example.invalid?access_token=hidden-secret");
        return f.fetcher(url, init);
      }) as typeof fetch;
      expect((await demandClient("hidden-secret", fetcher).preview(30, 20, 3)).lines).toHaveLength(
        2,
      );
      expect(reads).toBe(2);
      expect(JSON.stringify(log.mock.calls)).not.toContain("hidden-secret");
      expect(log.mock.calls[0]?.[1]).toMatchObject({
        resource: "/products",
        method: "GET",
        attempt: 1,
      });
    } finally {
      log.mockRestore();
    }
  });
  it("never repeats a creation POST after a lost response", async () => {
    const f = fixture();
    let posts = 0;
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fetcher = (async (url, init) => {
        if (init?.method === "POST") {
          posts++;
          throw new TypeError("Connection lost");
        }
        return f.fetcher(url, init);
      }) as typeof fetch;
      const client = demandClient("fake", fetcher),
        preview = await client.preview(30, 20, 3);
      await expect(
        client.create({
          ...preview,
          requestId: "00000000-0000-4000-8000-000000000001",
          lines: [{ id: 41, quantity: 6 }],
        }),
      ).rejects.toThrow("criação não confirmada");
      expect(posts).toBe(1);
    } finally {
      log.mockRestore();
    }
  });
  it("identifies fractionable goods through their own VM catalog even with integer balances", async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const path = new URL(String(url)).pathname;
      if (path === "/api/v1/machines/30") return Response.json({ distribution_center_id: null });
      if (path.endsWith("/current_planogram")) return Response.json(plan());
      if (path.endsWith("/products")) return Response.json([products()[0]]);
      if (path.endsWith("/fractionable_products"))
        return Response.json([{ id: 502, name: "Produto por peso", supply_category_id: 3 }]);
      return Response.json({ id: 20, machine_id: 30, location_id: 182548, removed_at: null });
    });
    const preview = await demandClient("fake", fetcher).preview(30, 20, 3);
    expect(preview.lines.map((l) => l.id)).toEqual([41]);
    expect(preview.excluded).toEqual([{ name: "Produto por peso", reason: "Produto fracionável" }]);
    const productsCall = fetcher.mock.calls.find(([url]) =>
      new URL(String(url)).pathname.endsWith("/products"),
    )!;
    expect(new URL(String(productsCall[0])).searchParams.get("per_page")).toBe("1000");
  });
  it("suggests PAR minus current balance, keeps line IDs and excludes unsupported items", () => {
    const p = plan();
    p.items.push({
      id: 43,
      good_id: 501,
      type: "VirtualCoil",
      status: "active",
      par_level: 20,
      current_balance: 0,
    });
    expect(suggestDemand(p, products(), 3).lines.map((l) => [l.id, l.quantity])).toEqual([
      [42, 8],
      [41, 7],
    ]);
    expect(suggestDemand(p, products(), 4).lines).toEqual([]);
    p.items[0].current_balance = null as unknown as number;
    const result = suggestDemand(p, products(), 3);
    expect(result.lines).toHaveLength(1);
    expect(result.excluded[0].reason).toContain("saldo");
  });
  it("rejects repeated lines and does not guess a missing product", () => {
    const p = plan();
    p.items.push(p.items[0]);
    expect(() => suggestDemand(p, products(), 3)).toThrow("duplicadas");
    expect(() => suggestDemand(plan(), [], 3)).toThrow("cadastro de produtos");
  });
  it("creates only reviewed positive quantities with the public documented contract", async () => {
    const f = fixture(),
      preview = await f.client.preview(30, 20, 3);
    await f.client.create({
      ...preview,
      requestId: "00000000-0000-4000-8000-000000000001",
      lines: [
        { id: 41, quantity: 6 },
        { id: 42, quantity: 0 },
      ],
    });
    expect(f.posts).toBe(1);
    const post = f.fetcher.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(new URL(String(post[0])).pathname).toBe(
      "/api/v1/machines/30/installations/20/pick_lists",
    );
    expect(post[1]?.redirect).toBe("manual");
    expect(JSON.parse(String(post[1]?.body))).toEqual({
      pick_list: {
        planogram_id: 10,
        supply_category_id: 3,
        notes: "Youmart demanda 00000000-0000-4000-8000-000000000001",
        items_attributes: [{ planogram_item_id: 41, quantity: 6 }],
      },
    });
  });
  it("blocks stale suggestions and refuses an existing open category without writing", async () => {
    const f = fixture(),
      preview = await f.client.preview(30, 20, 3),
      input = {
        ...preview,
        requestId: "00000000-0000-4000-8000-000000000001",
        lines: [{ id: 41, quantity: 6 }],
      };
    f.change();
    await expect(f.client.create(input)).rejects.toThrow("saldo ou planograma mudou");
    expect(f.posts).toBe(0);
    f.setExisting([{ id: 97, status: "confirmed", supply_category_id: 3 }]);
    await expect(f.client.create(input)).rejects.toThrow("Já existe");
    expect(f.posts).toBe(0);
  });
  it("recovers the same request after losing the creation response", async () => {
    const f = fixture(),
      preview = await f.client.preview(30, 20, 3),
      requestId = "00000000-0000-4000-8000-000000000001";
    f.setExisting([
      { id: 97, status: "confirmed", supply_category_id: 3, notes: "Youmart demanda " + requestId },
    ]);
    expect(
      await f.client.create({ ...preview, requestId, lines: [{ id: 41, quantity: 6 }] }),
    ).toEqual({ id: 97, recovered: true });
    expect(f.posts).toBe(0);
  });
  it("rejects enlarged quantities or fake line IDs without posting", async () => {
    const f = fixture(),
      preview = await f.client.preview(30, 20, 3),
      input = { ...preview, requestId: "00000000-0000-4000-8000-000000000001" };
    await expect(f.client.create({ ...input, lines: [{ id: 41, quantity: 8 }] })).rejects.toThrow(
      "não correspondem",
    );
    await expect(f.client.create({ ...input, lines: [{ id: 999, quantity: 1 }] })).rejects.toThrow(
      "não correspondem",
    );
    expect(f.posts).toBe(0);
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
