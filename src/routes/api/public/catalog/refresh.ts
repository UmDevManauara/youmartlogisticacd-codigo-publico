import { createFileRoute } from "@tanstack/react-router";
import { runCatalogCron } from "../../../../lib/shared-catalog-cron.server";
export const Route = createFileRoute("/api/public/catalog/refresh")({
  server: { handlers: { POST: ({ request }) => runCatalogCron(request, true) } },
});
