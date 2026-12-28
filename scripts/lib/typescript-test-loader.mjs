import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export async function resolve(specifier, context, next) {
  const base = specifier.startsWith("@/") ? path.join(root, specifier.slice(2))
    : specifier.startsWith(".") && context.parentURL?.startsWith("file:") ? fileURLToPath(new URL(specifier, context.parentURL)) : undefined;
  if (base && !path.extname(base)) {
    for (const file of [`${base}.ts`, `${base}.mjs`, path.join(base, "index.ts")]) {
      if (existsSync(file)) return next(pathToFileURL(file).href, context);
    }
  }
  return next(specifier, context);
}
