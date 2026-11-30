import { cp, mkdir, readFile, writeFile, rm, lstat, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, relative, isAbsolute } from "node:path";
import { createHash } from "node:crypto";
const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const target = join(root, "public", "separacao"),
  source = join(root, "pwa-repositor", "dist");
const rel = relative(root, target);
if (isAbsolute(rel) || rel.startsWith("..") || target !== join(root, "public", "separacao"))
  throw Error("Unsafe generated asset target.");
const index = await readFile(join(source, "index.html"));
const previous = await lstat(target).catch(() => null);
if (previous) {
  if (previous.isSymbolicLink()) throw Error("Generated target cannot be a symlink.");
  await readFile(join(target, ".generated-pwa.json"));
  await rm(target, { recursive: true });
}
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });
await writeFile(
  join(target, ".generated-pwa.json"),
  JSON.stringify(
    { source: "pwa-repositor", indexSha256: createHash("sha256").update(index).digest("hex") },
    null,
    2,
  ) + "\n",
);
console.log("PWA assets integrated into " + target);
