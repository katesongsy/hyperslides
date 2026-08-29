import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  deckIntentV1Schema,
  deckManifestSchema,
  readManifest,
  readSlide,
  slideSchema,
} from "@hyperslides/core";

function literalNumber(value: number | { variable: string }): number {
  if (typeof value !== "number")
    throw new Error("Starter templates must use literal slide geometry");
  return value;
}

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
  const manifest = readManifest(
    JSON.parse(await readFile(manifestPath, "utf8")),
  ).document;
  manifest.title =
    options.name ?? (basename(target) === "." ? "My Deck" : basename(target));
  manifest.id = slug(manifest.title);
  manifest.layout =
    options.layout === "standard"
      ? { width: 10, height: 7.5 }
      : { width: 13.333, height: 7.5 };
  const parsed = deckManifestSchema.parse(manifest);
  await writeFile(manifestPath, `${JSON.stringify(parsed, null, 2)}\n`);

  const intentPath = resolve(target, "hyperslides.intent.json");
  const intent = deckIntentV1Schema.parse({
    ...JSON.parse(await readFile(intentPath, "utf8")),
    deckId: parsed.id,
  });
  const intentSlideIds = new Set(intent.slides.map((slide) => slide.id));
  for (const reference of parsed.slides) {
    if (!intentSlideIds.has(reference.id))
      throw new Error(`Starter intent is missing slide id: ${reference.id}`);
  }
  await writeFile(intentPath, `${JSON.stringify(intent, null, 2)}\n`);

  const horizontalScale = options.layout === "standard" ? 10 / 13.333 : 1;
  await Promise.all(
    parsed.slides.map(async (reference) => {
      const slidePath = resolve(target, reference.source);
      const source = readSlide(
        JSON.parse(await readFile(slidePath, "utf8")),
      ).document;
      const scaled = slideSchema.parse({
        ...source,
        elements: source.elements.map((element) => ({
          ...element,
          x:
            Math.round(literalNumber(element.x) * horizontalScale * 1000) /
            1000,
          w:
            Math.round(literalNumber(element.w) * horizontalScale * 1000) /
            1000,
        })),
      });
      await writeFile(slidePath, `${JSON.stringify(scaled, null, 2)}\n`);
    }),
  );
  return {
    directory: target,
    manifest: "hyperslides.json",
    intent: "hyperslides.intent.json",
    slides: parsed.slides.map((item) => item.source),
  };
}
