import type { DemandPreview } from "@/lib/cd/vm-demand.server";

export class CDRequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public preview?: DemandPreview,
  ) {
    super(message);
  }
}
