import { describe, expect, it } from "vitest";
import { checkProject } from "./check.js";
import type { DeckManifest, SlideDocument } from "./schema.js";

const manifest: DeckManifest = {
  schemaVersion: 1,
  id: "deck",
  title: "Deck",
  layout: { width: 10, height: 5.625 },
  theme: {
    fonts: { heading: "Aptos", body: "Aptos" },
    colors: { background: "FFFFFF", text: "111111", accent: "6655DD" },
  },
  slides: [{ id: "one", source: "slides/one.json" }],
};

it("reports bounds, overlap, text size, and missing assets", async () => {
  const slide: SlideDocument = {
    schemaVersion: 1,
    id: "one",
    name: "One",
    elements: [
      {
        id: "tiny",
        type: "text",
        x: 9,
        y: 0,
        w: 2,
        h: 1,
        text: "Tiny",
        style: { fontSize: 8 },
      },
      {
        id: "photo",
        type: "image",
        x: 9.5,
        y: 0,
        w: 0.4,
        h: 1,
        src: "assets/no.png",
        fit: "contain",
      },
    ],
  };
  const report = await checkProject(
    {
      root: ".",
      manifest,
      slides: [slide],
      slideSources: { one: "slides/one.json" },
    },
    { assetExists: () => false },
  );
  expect(report.diagnostics.map((item) => item.code)).toEqual(
    expect.arrayContaining([
      "element.out-of-bounds",
      "element.overlap",
      "text.minimum-font-size",
      "image.asset-missing",
      "image.alt-missing",
    ]),
  );
});

it("reports duplicate references, document IDs, and reference mismatches", async () => {
  const invalidManifest: DeckManifest = {
    ...manifest,
    slides: [
      { id: "first", source: "slides/first.json" },
      { id: "first", source: "slides/second.json" },
    ],
  };
  const duplicate: SlideDocument = {
    schemaVersion: 1,
    id: "wrong",
    name: "Wrong",
    elements: [],
  };
  const report = await checkProject({
    root: ".",
    manifest: invalidManifest,
    slides: [duplicate, duplicate],
    slideEntries: [
      {
        referenceId: "first",
        source: "slides/first.json",
        slide: duplicate,
      },
      {
        referenceId: "first",
        source: "slides/second.json",
        slide: duplicate,
      },
    ],
    slideSources: { first: "slides/first.json" },
  });
  expect(report.diagnostics.map((item) => item.code)).toEqual(
    expect.arrayContaining([
      "slide.reference-duplicate",
      "slide.id-mismatch",
      "slide.id-duplicate",
    ]),
  );
});

describe("intentional overlap", () => {
  it("is ignored", async () => {
    const slide: SlideDocument = {
      schemaVersion: 1,
      id: "one",
      name: "One",
      elements: [
        {
          id: "a",
          type: "shape",
          shape: "rectangle",
          x: 0,
          y: 0,
          w: 2,
          h: 2,
          decorative: true,
        },
        { id: "b", type: "text", x: 1, y: 1, w: 2, h: 1, text: "ok" },
      ],
    };
    const report = await checkProject({
      root: ".",
      manifest,
      slides: [slide],
      slideSources: { one: "slides/one.json" },
    });
    expect(report.diagnostics).toHaveLength(0);
  });
});
