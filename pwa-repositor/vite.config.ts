import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react-swc";
const backend = "http://127.0.0.1:5180";
const proxy: Record<string, ProxyOptions> = {
  "/api/pwa": {
    target: backend,
    changeOrigin: true,
    configure(server) {
      server.on("proxyReq", (outgoing, request) => {
        const origin = request.headers.origin;
        if (origin && new URL(origin).host === request.headers.host)
          outgoing.setHeader("origin", backend);
      });
    },
  },
};
export default defineConfig({
  plugins: [react()],
  base: "./",
  server: { proxy },
  preview: { proxy },
});
