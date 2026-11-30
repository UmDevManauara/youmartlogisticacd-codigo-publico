import { expect, it, vi } from "vitest";
import { vmstock } from "../../src/lib/cd/vmstock";

it("distinguishes a failed VM read from an uncertain write without retrying the write", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const fetcher = vi.fn(async () => { throw new TypeError("Network unavailable"); });
  try {
    const client = vmstock("fixture", fetcher);
    await expect(client.list()).rejects.toMatchObject({ uncertain: false, message: expect.stringContaining("consultar a lista") });
    await expect(client.start(123)).rejects.toMatchObject({ uncertain: true, message: expect.stringContaining("antes de novo envio") });
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { warn.mockRestore(); }
});

it("does not describe a malformed GET response as a potentially submitted order", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await expect(vmstock("fixture", async () => new Response("invalid-json")).list()).rejects.toMatchObject({ uncertain: false, failure: "invalid-response", message: expect.stringContaining("nenhuma alteração foi enviada") });
  } finally { warn.mockRestore(); }
});
