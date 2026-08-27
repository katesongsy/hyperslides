import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deckManifestSchema, slideSchema } from "@hyperslides/core";

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "my-deck"
  );
}

export async function initProject(
  directory: string,
  options: { name?: string; layout?: "wide" | "standard" } = {},
) {
  const target = resolve(directory);
  await mkdir(target, { recursive: true });
  if ((await readdir(target)).length > 0)
    throw new Error(`Directory is not empty: ${target}`);
  const template = fileURLToPath(
    new URL("../templates/starter", import.meta.url),
  );
  await cp(template, target, { recursive: true });
  await mkdir(resolve(target, "renders"), { recursive: true });
  const manifestPath = resolve(target, "hyperslides.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.title =
    options.name ?? (basename(target) === "." ? "My Deck" : basename(target));
  manifest.id = slug(manifest.title);
  manifest.layout =
    options.layout === "standard"
      ? { width: 10, height: 7.5 }
      : { width: 13.333, height: 7.5 };
  const parsed = deckManifestSchema.parse(manifest);
  await writeFile(manifestPath, `${JSON.stringify(parsed, null, 2)}\n`);
  if (options.layout === "standard") {
    const horizontalScale = 10 / 13.333;
    await Promise.all(
      parsed.slides.map(async (reference) => {
        const slidePath = resolve(target, reference.source);
        const source = slideSchema.parse(
          JSON.parse(await readFile(slidePath, "utf8")),
        );
        const scaled = slideSchema.parse({
          ...source,
          elements: source.elements.map((element) => ({
            ...element,
            x: Math.round(element.x * horizontalScale * 1000) / 1000,
            w: Math.round(element.w * horizontalScale * 1000) / 1000,
          })),
        });
        await writeFile(slidePath, `${JSON.stringify(scaled, null, 2)}\n`);
      }),
    );
  }
  return {
    directory: target,
    manifest: "hyperslides.json",
    slides: parsed.slides.map((item) => item.source),
  };
}
