import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { expect, it } from "vitest";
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
  await writeFile(
    join(root, "assets/pixel.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  await writeFile(
    join(root, "hyperslides.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "deck",
      title: "Deck",
      layout: { width: 10, height: 5.625 },
      theme: {
        fonts: { heading: "Aptos", body: "Aptos" },
        colors: { background: "FFFFFF", text: "111111", accent: "6655DD" },
      },
      slides: [{ id: "one", source: "slides/one.json" }],
    }),
  );
  await writeFile(
    join(root, "slides/one.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "one",
      name: "One",
      elements: [
        {
          id: "title",
          type: "text",
          x: 1,
          y: 0.5,
          w: 5,
          h: 1,
          text: "Editable",
          opacity: 0.5,
        },
        {
          id: "box",
          type: "shape",
          shape: "rectangle",
          x: 1,
          y: 2,
          w: 2,
          h: 1,
          fill: "6655DD",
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
          line: { color: "111111", width: 2 },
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
          src: "assets/pixel.png",
          alt: "Pixel",
          opacity: 0.5,
        },
      ],
    }),
  );
  const file = join(root, "deck.pptx");
  const result = await exportProject(await loadProject(root), file);
  return { root, file, result };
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
