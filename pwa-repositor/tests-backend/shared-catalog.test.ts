import { it, expect, vi, afterEach } from "vitest";
import { productMetadata, copyCatalogPhoto } from "../../src/lib/shared-catalog-worker.server";
import { readSharedStoreCatalog } from "../../src/lib/shared-catalog-read.server";
import { catalogDelta } from "../../src/lib/supply-catalog-delta";
afterEach(() => vi.unstubAllGlobals());
it("copies image bytes into Logistics storage and persists an immutable public photo URL", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }),
    ),
  );
  const upload = vi.fn(async () => ({ error: null })),
    update = vi.fn();
  const q: any = { eq: () => q, then: (f: any) => Promise.resolve({ error: null }).then(f) };
  const db: any = {
    storage: {
      from: (bucket: string) => {
        expect(bucket).toBe("cd-product-images");
        return {
          upload,
          getPublicUrl: (path: string) => ({ data: { publicUrl: "https://local/" + path } }),
        };
      },
    },
    from: () => ({
      update: (p: any) => {
        update(p);
        return q;
      },
    }),
  };
  await copyCatalogPhoto(db, 8, "https://production.images.vmpay.vertitecnologia.com.br/test.png");
  expect(upload).toHaveBeenCalledWith(
    expect.stringMatching(/^8\/[a-f0-9]{64}\.png$/),
    new Uint8Array([1, 2, 3]),
    expect.objectContaining({ contentType: "image/png" }),
  );
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({ foto_url: expect.stringMatching(/^https:\/\/local\/8\//) }),
  );
});
it("rejects private photo origins and oversized files before uploading", async () => {
  const fetch = vi.fn(
    async () =>
      new Response("", { headers: { "content-type": "image/png", "content-length": "9000000" } }),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(copyCatalogPhoto({} as any, 8, "https://127.0.0.1/private")).rejects.toThrow(
    /Origem/,
  );
  expect(fetch).not.toHaveBeenCalled();
  await expect(copyCatalogPhoto({} as any, 8, "https://images.example/large.png")).rejects.toThrow(
    /Foto/,
  );
});
it("stores identity and photo references without copying stock or expected quantities", () => {
  const result = productMetadata({
    id: 8,
    name: "Wafer",
    barcode: "789",
    additional_barcodes: [{ value: "123" }],
    image_url: "https://images.example/wafer.png",
    inventories: [{ quantity: 50 }],
    balance: 2,
    par: 10,
  });
  expect(result).toEqual({
    id: 8,
    nome: "Wafer",
    barcodes: ["789", "123"],
    ativo: true,
    foto_origem: "https://images.example/wafer.png",
  });
  expect(productMetadata({ id: 8, name: "Deleted", deleted_at: "now" }).ativo).toBe(false);
  expect(
    productMetadata({ id: 8, name: "Unsafe", image_url: "javascript:alert(1)" }),
  ).not.toHaveProperty("foto_origem");
});
it("includes updated photos in the phone delta", () => {
  expect(
    catalogDelta(
      [{ id: 1, name: "Wafer", barcodes: ["1"], imageUrl: "https://new" }],
      [{ id: 1, name: "Wafer", barcodes: ["1"], imageUrl: "https://old" }],
    ).upsert,
  ).toHaveLength(1);
});
it("serves store metadata from the shared database without calling VM", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const db: any = {
    rpc: async () => ({ data: true }),
    from: (table: string) => {
      const data: any =
        table === "cd_catalog_installations"
          ? [{ produtos: [8], sincronizado_em: "2026-11-06T15:00:00Z" }]
          : table === "cd_catalog_products"
            ? [{ id: 8, nome: "Wafer", barcodes: ["789"], foto_url: "https://local/photo.png" }]
            : table === "cd_catalog_state"
              ? { ultimo_sucesso: "2026-11-06T15:00:00Z" }
              : null;
      const q: any = {
        select: () => q,
        eq: () => q,
        in: () => q,
        insert: () => q,
        single: async () => ({
          data: table === "cd_abastecimento_catalogos" ? { id: "snapshot" } : data,
          error: null,
        }),
        then: (r: any) => Promise.resolve({ data, error: null }).then(r),
      };
      return q;
    },
  };
  const result = await readSharedStoreCatalog(db, "user", "store");
  expect(result.products).toEqual([
    { id: 8, name: "Wafer", barcodes: ["789"], imageUrl: "https://local/photo.png" },
  ]);
  expect(fetch).not.toHaveBeenCalled();
});
