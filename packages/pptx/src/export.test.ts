import { mkdtemp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { expect, it } from "vitest";
import { resolveProject, parseVariableOverrides } from "@hyperslides/core";
import { loadProject } from "@hyperslides/core/node";
import { exportProject } from "./export.js";
import { verifyPptx } from "./verify.js";

const expected = {
  slides: [{ textObjects: 1, shapeObjects: 2, imageObjects: 1 }],
};

async function exportedFixture() {
  const root = await mkdtemp(join(tmpdir(), "hyperslides-pptx-"));
  await mkdir(join(root, "slides"));
  await mkdir(join(root, "assets"));
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const overridePixel = Buffer.concat([pixel, Buffer.from("override-asset")]);
  await writeFile(join(root, "assets/pixel.png"), pixel);
  await writeFile(join(root, "assets/override.png"), overridePixel);
  await writeFile(
    join(root, "hyperslides.json"),
    JSON.stringify({
      schemaVersion: 2,
      id: "deck",
      title: "Deck",
      layout: { width: 10, height: 5.625 },
      theme: {
        fonts: { heading: "Aptos", body: "Aptos" },
        colors: {
          background: "FFFFFF",
          surface: "F7F7F7",
          text: "111111",
          mutedText: "666666",
          accent: "6655DD",
        },
      },
      variables: {
        headline: { type: "string", default: "Editable" },
        brand: { type: "color", default: "6655DD" },
        photo: { type: "asset", default: "assets/pixel.png" },
        bodyFont: { type: "string", default: "Aptos" },
        strokeWidth: { type: "number", default: 2 },
      },
      slides: [{ id: "one", source: "slides/one.json" }],
    }),
  );
  await writeFile(
    join(root, "slides/one.json"),
    JSON.stringify({
      schemaVersion: 2,
      id: "one",
      name: "One",
      background: { color: { role: "surface" } },
      elements: [
        {
          id: "title",
          type: "text",
          x: 1,
          y: 0.5,
          w: 5,
          h: 1,
          text: { variable: "headline" },
          opacity: 0.5,
          style: {
            fontFamily: { variable: "bodyFont" },
            color: { role: "text" },
          },
        },
        {
          id: "box",
          type: "shape",
          shape: "rectangle",
          x: 1,
          y: 2,
          w: 2,
          h: 1,
          fill: { variable: "brand" },
          line: { color: "111111", width: 1 },
          opacity: 0.5,
          decorative: true,
        },
        {
          id: "line",
          type: "shape",
          shape: "line",
          x: 4,
          y: 2,
          w: 2,
          h: 0.1,
          line: { color: "111111", width: { variable: "strokeWidth" } },
          opacity: 0.5,
          decorative: true,
        },
        {
          id: "image",
          type: "image",
          x: 7,
          y: 1,
          w: 1,
          h: 1,
          src: { variable: "photo" },
          alt: "Pixel",
          opacity: 0.5,
        },
      ],
    }),
  );
  const file = join(root, "deck.pptx");
  const project = await loadProject(root);
  const result = await exportProject(resolveProject(project), file);
  return { root, file, result, project, overridePixel };
}

it("exports exact native text, shape, and image object counts", async () => {
  const { file, result } = await exportedFixture();
  expect(result.verification).toMatchObject({
    slideCount: 1,
    textObjectCount: 1,
    shapeObjectCount: 2,
    imageObjectCount: 1,
  });
  const zip = await JSZip.loadAsync(await readFile(file));
  const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
  expect(
    (xml.match(/<a:alpha val="50000"\/>/g) ?? []).length,
  ).toBeGreaterThanOrEqual(4);
  expect(xml).toContain("Editable");
  expect(xml).toContain("F7F7F7");
});

it("exports overridden resolved text, color, font, line width, and variable-selected asset", async () => {
  const { root, project, overridePixel } = await exportedFixture();
  const file = join(root, "override.pptx");
  await exportProject(
    resolveProject(
      project,
      parseVariableOverrides(
        {
          schemaVersion: 2,
          variables: {
            headline: "Overridden",
            brand: "ff0000",
            photo: "assets/override.png",
            bodyFont: "Courier New",
            strokeWidth: 4,
          },
        },
        project.manifest.variables,
      ),
    ),
    file,
  );
  const zip = await JSZip.loadAsync(await readFile(file));
  const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
  const mediaPath = Object.keys(zip.files).find(
    (path) => path.startsWith("ppt/media/") && !zip.files[path]!.dir,
  );
  expect(mediaPath).toBeTruthy();
  const media = await zip.file(mediaPath!)!.async("nodebuffer");
  expect(xml).toContain("Overridden");
  expect(xml).toContain("FF0000");
  expect(xml).toContain('typeface="Courier New"');
  expect(xml).toContain('w="50800"');
  expect(media.equals(overridePixel)).toBe(true);
});

it("rejects unsupported image formats before PptxGenJS handles the asset", async () => {
  const { root, project } = await exportedFixture();
  await writeFile(join(root, "assets/photo.gif"), "gif");
  const resolved = structuredClone(resolveProject(project));
  (resolved.slides[0]!.elements[3]! as { src: string }).src =
    "assets/photo.gif";
  (
    resolved.slideEntries[0]! as { slide: (typeof resolved.slides)[number] }
  ).slide = resolved.slides[0]!;
  await expect(
    exportProject(resolved, join(root, "unsupported.pptx")),
  ).rejects.toThrow("Unsupported image format");
});

it("rejects symlink-escaping image assets during direct export", async () => {
  const { root, project } = await exportedFixture();
  const outside = await mkdtemp(join(tmpdir(), "hyperslides-pptx-outside-"));
  await writeFile(join(outside, "secret.png"), "secret");
  await symlink(join(outside, "secret.png"), join(root, "assets/secret.png"));
  const file = join(root, "escaped.pptx");
  await expect(
    exportProject(
      resolveProject(
        project,
        parseVariableOverrides(
          {
            schemaVersion: 2,
            variables: { photo: "assets/secret.png" },
          },
          project.manifest.variables,
        ),
      ),
      file,
    ),
  ).rejects.toThrow("Symlink escapes project");
});

it("rejects a package with a missing relationship target", async () => {
  const { root, file } = await exportedFixture();
  const zip = await JSZip.loadAsync(await readFile(file));
  zip.remove("ppt/theme/theme1.xml");
  const corrupt = join(root, "missing-theme.pptx");
  await writeFile(corrupt, await zip.generateAsync({ type: "nodebuffer" }));
  await expect(verifyPptx(corrupt, expected)).rejects.toThrow(
    "Invalid PPTX relationship",
  );
});

it("rejects a package missing an expected native shape object", async () => {
  const { root, file } = await exportedFixture();
  const zip = await JSZip.loadAsync(await readFile(file));
  const path = "ppt/slides/slide1.xml";
  const xml = await zip.file(path)!.async("string");
  let removed = false;
  const modified = xml.replace(
    /<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>/g,
    (block) => {
      if (!removed && !block.includes("<p:txBody")) {
        removed = true;
        return "";
      }
      return block;
    },
  );
  expect(removed).toBe(true);
  zip.file(path, modified);
  const corrupt = join(root, "missing-shape.pptx");
  await writeFile(corrupt, await zip.generateAsync({ type: "nodebuffer" }));
  await expect(verifyPptx(corrupt, expected)).rejects.toThrow(
    "expected 2 shapeObjects",
  );
});

it("rejects a package with a missing image media part", async () => {
  const { root, file } = await exportedFixture();
  const zip = await JSZip.loadAsync(await readFile(file));
  const media = Object.keys(zip.files).find((path) =>
    path.startsWith("ppt/media/"),
  );
  expect(media).toBeTruthy();
  zip.remove(media!);
  const corrupt = join(root, "missing-media.pptx");
  await writeFile(corrupt, await zip.generateAsync({ type: "nodebuffer" }));
  await expect(verifyPptx(corrupt, expected)).rejects.toThrow(
    "Invalid PPTX relationship",
  );
});
