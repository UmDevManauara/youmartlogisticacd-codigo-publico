import { build } from "esbuild";
import { fileURLToPath } from "node:url";
await build({
  absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
  entryPoints: ["shared/box-label.ts"],
  outfile: "emissor-electron/src/box-label.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["qrcode"],
  minify: true,
});
console.log("Desktop label renderer compiled.");
