import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { readFile } from "node:fs/promises";

const require = createRequire(import.meta.url);

async function readRuntimeFile(file: string): Promise<string> {
  const source = await readFile(file, "utf8");
  if (!source.trim()) throw new Error(`Empty browser runtime asset: ${file}`);
  return source.replace(/\n?\/\/# sourceMappingURL=.*$/m, "");
}

async function readResolvedSibling(
  packageName: string,
  entry: string,
): Promise<string> {
  const resolved = require.resolve(packageName);
  return readRuntimeFile(join(dirname(resolved), entry));
}

export interface AnimationRuntimeAssets {
  core: string;
  gsap: string;
  player: string;
}

let cached: Promise<AnimationRuntimeAssets> | undefined;

export function loadAnimationRuntimeAssets(): Promise<AnimationRuntimeAssets> {
  cached ??= Promise.all([
    readRuntimeFile(require.resolve("@hyperframes/core/runtime")),
    readResolvedSibling("gsap/dist/gsap.js", "gsap.min.js"),
    readResolvedSibling("@hyperframes/player", "hyperframes-player.global.js"),
  ]).then(([core, gsap, player]) => ({ core, gsap, player }));
  return cached;
}
