import { expect, it, vi } from "vitest";
import { uuid } from "./uuid";
it("generates secure v4 identifiers when randomUUID is unavailable on LAN HTTP", () => {
  const original = crypto.randomUUID;
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
  try {
    const ids = Array.from({length:100}, () => uuid());
    expect(new Set(ids).size).toBe(100);
    ids.forEach(id => expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/));
  } finally { vi.unstubAllGlobals(); }
  expect(crypto.randomUUID).toBe(original);
});
