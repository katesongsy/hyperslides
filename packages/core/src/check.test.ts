import { describe, expect, it } from "vitest";
import { checkProject } from "./check.js";
import { contrastRatio } from "./contrast.js";
import { resolveProject } from "./resolve.js";
import type { CanonicalProjectSnapshot } from "./snapshot.js";
import type { SlideDocumentV2 } from "./schema-v2.js";

const manifest = {
  schemaVersion: 2 as const,
  id: "deck",
  title: "Deck",
  layout: { width: 10, height: 5.625 },
  theme: {
    fonts: { heading: "Aptos", body: "Aptos" },
    colors: {
      background: "FFFFFF",
      surface: "FFFFFF",
      text: "111111",
      mutedText: "111111",
      accent: "6655DD",
    },
  },
  variables: {},
  slides: [{ id: "one", source: "slides/one.json" }],
};

function project(slides: SlideDocumentV2[]): CanonicalProjectSnapshot {
  return {
    root: ".",
    manifest,
    slides,
    slideEntries: slides.map((slide) => ({
      referenceId: slide.id,
      source: `slides/${slide.id}.json`,
      slide,
      revision: slide.id,
    })),
    slideSources: Object.fromEntries(
      slides.map((slide) => [slide.id, `slides/${slide.id}.json`]),
    ),
    slideRevisions: Object.fromEntries(
      slides.map((slide) => [slide.id, slide.id]),
    ),
    revision: "project",
    sourceVersions: {
      manifest: 2,
      slides: Object.fromEntries(slides.map((slide) => [slide.id, 2])),
    },
  };
}

function slide(elements: SlideDocumentV2["elements"]): SlideDocumentV2 {
  return { schemaVersion: 2, id: "one", name: "One", elements };
}

it("reports bounds, overlap, text size, and missing assets on resolved snapshots", async () => {
  const source = slide([
    {
      id: "tiny",
      type: "text",
      x: 9,
      y: 0,
      w: 2,
      h: 1,
      text: "Tiny",
      style: { fontSize: 8, color: "000000" },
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
  ]);
  const report = await checkProject(resolveProject(project([source])), {
    assetExists: () => false,
  });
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

it("reports duplicate animation ids and missing targets", async () => {
  const source: SlideDocumentV2 = {
    ...slide([
      {
        id: "title",
        type: "text",
        x: 1,
        y: 1,
        w: 3,
        h: 1,
        text: "Title",
      },
    ]),
    animations: [
      { id: "enter", target: "title", cue: 0, effect: "fade-in" },
      { id: "enter", target: "missing", cue: 1, effect: "fade-up" },
    ],
  };
  const report = await checkProject(resolveProject(project([source])));
  expect(report.diagnostics.map((item) => item.code)).toEqual(
    expect.arrayContaining([
      "animation.id-duplicate",
      "animation.target-missing",
    ]),
  );
});

it("reports unsupported image formats before asset lookup", async () => {
  const source = slide([
    {
      id: "photo",
      type: "image",
      x: 1,
      y: 1,
      w: 1,
      h: 1,
      src: "assets/photo.png",
      fit: "contain",
      decorative: true,
    },
  ]);
  const resolved = structuredClone(resolveProject(project([source])));
  (resolved.slides[0]!.elements[0]! as { src: string }).src =
    "assets/photo.gif";
  (
    resolved.slideEntries[0]! as { slide: (typeof resolved.slides)[number] }
  ).slide = resolved.slides[0]!;
  const assetExists = () => {
    throw new Error("asset lookup should not run for unsupported formats");
  };
  const report = await checkProject(resolved, { assetExists });
  expect(report.diagnostics.map((item) => item.code)).toContain(
    "image.format-unsupported",
  );
});

it("reports duplicate references, document IDs, and reference mismatches", async () => {
  const source: CanonicalProjectSnapshot = {
    ...project([
      { schemaVersion: 2, id: "wrong", name: "Wrong", elements: [] },
      { schemaVersion: 2, id: "wrong", name: "Wrong", elements: [] },
    ]),
    manifest: {
      ...manifest,
      slides: [
        { id: "first", source: "slides/first.json" },
        { id: "first", source: "slides/second.json" },
      ],
    },
    slideEntries: [
      {
        referenceId: "first",
        source: "slides/first.json",
        slide: { schemaVersion: 2, id: "wrong", name: "Wrong", elements: [] },
        revision: "a",
      },
      {
        referenceId: "first",
        source: "slides/second.json",
        slide: { schemaVersion: 2, id: "wrong", name: "Wrong", elements: [] },
        revision: "b",
      },
    ],
  };
  const report = await checkProject(resolveProject(source));
  expect(report.diagnostics.map((item) => item.code)).toEqual(
    expect.arrayContaining([
      "slide.reference-duplicate",
      "slide.id-mismatch",
      "slide.id-duplicate",
    ]),
  );
});

describe("contrast", () => {
  it("calculates exact extremes and does not warn at threshold", async () => {
    expect(contrastRatio("000000", "FFFFFF")).toBeCloseTo(21);
    expect(contrastRatio("FFFFFF", "FFFFFF")).toBeCloseTo(1);
    const report = await checkProject(
      resolveProject(
        project([
          slide([
            {
              id: "large",
              type: "text",
              x: 1,
              y: 1,
              w: 4,
              h: 1,
              text: "Large",
              style: { color: "949494", fontSize: 18 },
            },
          ]),
        ]),
      ),
    );
    expect(report.diagnostics.map((item) => item.code)).not.toContain(
      "text.contrast-minimum",
    );
  });

  it("warns for provable slide and rectangle contrast failures", async () => {
    const report = await checkProject(
      resolveProject(
        project([
          slide([
            {
              id: "low-slide",
              type: "text",
              x: 1,
              y: 1,
              w: 2,
              h: 1,
              text: "Low",
              style: { color: "EEEEEE" },
            },
            {
              id: "back",
              type: "shape",
              shape: "rectangle",
              x: 1,
              y: 3,
              w: 3,
              h: 1,
              fill: "EEEEEE",
              line: { color: "EEEEEE", width: 0 },
              decorative: true,
            },
            {
              id: "low-rect",
              type: "text",
              x: 1.2,
              y: 3.1,
              w: 2,
              h: 0.5,
              text: "Low",
              style: { color: "FFFFFF" },
            },
          ]),
        ]),
      ),
    );
    expect(
      report.diagnostics.filter(
        (item) => item.code === "text.contrast-minimum",
      ),
    ).toHaveLength(2);
  });

  it("stays silent for ambiguous backgrounds and allowOverlap does not suppress contrast", async () => {
    const report = await checkProject(
      resolveProject(
        project([
          slide([
            {
              id: "image",
              type: "image",
              x: 0,
              y: 0,
              w: 4,
              h: 5,
              src: "assets/pixel.png",
              fit: "contain",
              decorative: true,
            },
            {
              id: "ambiguous",
              type: "text",
              x: 1,
              y: 1,
              w: 3,
              h: 1,
              text: "Manual",
              style: { color: "EEEEEE" },
            },
            {
              id: "higher-decorative",
              type: "shape",
              shape: "rectangle",
              x: 1,
              y: 1,
              w: 3,
              h: 1,
              fill: "000000",
              decorative: true,
            },
            {
              id: "allow",
              type: "text",
              x: 5,
              y: 1,
              w: 3,
              h: 1,
              text: "Allow",
              allowOverlap: true,
              style: { color: "EEEEEE" },
            },
          ]),
        ]),
      ),
    );
    expect(
      report.diagnostics.filter(
        (item) => item.code === "text.contrast-minimum",
      ),
    ).toHaveLength(1);
  });
});
