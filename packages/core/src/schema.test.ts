import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { readSlide } from "./migration.js";
import { deckManifestV1Schema, slideV1Schema } from "./schema-v1.js";
import {
  deckManifestSchema,
  isSafeProjectRelativePath,
  safeImageProjectRelativePathSchema,
  safeProjectRelativePathSchema,
  slideSchema,
} from "./schema.js";

const v1Slide = {
  schemaVersion: 1 as const,
  id: "slide-1",
  name: "Slide",
  elements: [],
};

const v2Manifest = {
  schemaVersion: 2 as const,
  id: "deck",
  title: "Deck",
  layout: { width: 10, height: 5.625 },
  theme: {
    fonts: { heading: "Aptos Display", body: "Aptos" },
    colors: {
      background: "ffffff",
      surface: "F7F7F7",
      text: "111111",
      mutedText: "666666",
      accent: "6655DD",
    },
  },
  variables: {
    headline: { type: "string", default: "Hello" },
    amount: { type: "number", default: 12 },
    enabled: { type: "boolean", default: true },
    brand: { type: "color", default: "aabbcc" },
    hero: { type: "asset", default: "assets/hero.png" },
  },
  slides: [{ id: "slide-1", source: "slides/one.json" }],
};

const schemaFiles = [
  "project-v1.schema.json",
  "slide-v1.schema.json",
  "project-v2.schema.json",
  "slide-v2.schema.json",
  "variables-v2.schema.json",
  "intent-v1.schema.json",
];

const schemaDir = new URL("../schemas/", import.meta.url);

function decodePointerToken(value: string): string {
  return value.replace(/~1/g, "/").replace(/~0/g, "~");
}

function lookupJsonPointer(document: unknown, pointer: string): unknown {
  if (!pointer.startsWith("#")) return undefined;
  const path = pointer.slice(1);
  if (path === "") return document;
  if (!path.startsWith("/")) return undefined;
  return path
    .slice(1)
    .split("/")
    .map(decodePointerToken)
    .reduce<unknown>((current, segment) => {
      if (current === undefined || current === null) return undefined;
      return (current as Record<string, unknown>)[segment];
    }, document);
}

function collectLocalReferences(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(collectLocalReferences);
  if (typeof value !== "object" || value === null) return [];
  const entries = Object.entries(value as Record<string, unknown>);
  return entries.flatMap(([key, nested]) =>
    key === "$ref" && typeof nested === "string"
      ? [nested]
      : collectLocalReferences(nested),
  );
}

function v1StaticPathPattern(schema: unknown): RegExp {
  const pattern = (schema as { $defs: { path: { not: { pattern: string } } } })
    .$defs.path.not.pattern;
  return new RegExp(pattern);
}

const v2Slide = {
  schemaVersion: 2 as const,
  id: "slide-1",
  name: "Slide",
  background: { color: { role: "background" } },
  elements: [
    {
      id: "title",
      type: "text",
      x: 1,
      y: 1,
      w: { variable: "amount" },
      h: 1,
      text: { variable: "headline" },
      style: {
        fontFamily: { role: "heading" },
        color: { variable: "brand" },
        bold: { variable: "enabled" },
      },
    },
    {
      id: "image",
      type: "image",
      x: 1,
      y: 3,
      w: 2,
      h: 1,
      src: { variable: "hero" },
      fit: "cover",
    },
  ],
};

describe("versioned schemas", () => {
  it("keeps canonical aliases on v2 and explicit v1 parsing separate", () => {
    expect(slideV1Schema.parse(v1Slide)).toEqual(v1Slide);
    expect(() => slideSchema.parse(v1Slide)).toThrow();
    expect(readSlide(v1Slide)).toMatchObject({
      sourceVersion: 1,
      migrated: true,
      document: { schemaVersion: 2 },
    });
    expect(deckManifestSchema.parse(v2Manifest).theme.colors.background).toBe(
      "FFFFFF",
    );
    expect(slideSchema.parse(v2Slide)).toMatchObject({ schemaVersion: 2 });
  });

  it("accepts only strict declarative animation presets", () => {
    expect(
      slideSchema.parse({
        ...v2Slide,
        animations: [
          {
            id: "title-enter",
            target: "title",
            cue: 0,
            effect: "fade-up",
            duration: { variable: "amount" },
            ease: "power3.out",
          },
        ],
      }).animations,
    ).toHaveLength(1);
    expect(() =>
      slideSchema.parse({
        ...v2Slide,
        animations: [
          {
            id: "unsafe",
            target: "#title",
            cue: 0,
            effect: "custom",
            script: "alert(1)",
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      slideSchema.parse({
        ...v2Slide,
        animations: [
          {
            id: "bad-duration",
            target: "title",
            cue: 0,
            effect: "fade-in",
            duration: 0,
          },
        ],
      }),
    ).toThrow();
  });

  it("rejects strict-object violations, malformed roles, and unsafe paths", () => {
    expect(() =>
      deckManifestV1Schema.parse({
        ...v2Manifest,
        schemaVersion: 1,
        theme: {
          fonts: v2Manifest.theme.fonts,
          colors: { background: "FFFFFF", text: "111111", accent: "6655DD" },
        },
        variables: {},
      }),
    ).toThrow();
    expect(() =>
      slideSchema.parse({
        ...v2Slide,
        background: { color: { role: "not-a-role" } },
      }),
    ).toThrow();
    expect(() =>
      slideSchema.parse({
        ...v2Slide,
        elements: [{ id: "x", type: "video", x: 0, y: 0, w: 1, h: 1 }],
      }),
    ).toThrow();
    expect(() =>
      safeProjectRelativePathSchema.parse("../secret.png"),
    ).toThrow();
  });

  it("keeps v1 runtime and static project/slide path safety in parity", async () => {
    const staticProjectV1 = JSON.parse(
      await readFile(new URL("project-v1.schema.json", schemaDir), "utf8"),
    );
    const staticSlideV1 = JSON.parse(
      await readFile(new URL("slide-v1.schema.json", schemaDir), "utf8"),
    );
    const staticUnsafePatterns = [
      v1StaticPathPattern(staticProjectV1),
      v1StaticPathPattern(staticSlideV1),
    ];
    const fixtures = [
      "slides/foo..json",
      "slides/nested/one.json",
      "slides\\nested\\one.json",
      "../secret.json",
      "slides/../secret.json",
      "slides\\..\\secret.json",
      "/tmp/secret.json",
      "\\\\server\\share\\secret.json",
      "C:\\secret.json",
    ];
    for (const fixture of fixtures) {
      for (const staticUnsafePattern of staticUnsafePatterns)
        expect(!staticUnsafePattern.test(fixture), fixture).toBe(
          isSafeProjectRelativePath(fixture),
        );
      const manifest = {
        schemaVersion: 1 as const,
        id: v2Manifest.id,
        title: v2Manifest.title,
        layout: v2Manifest.layout,
        theme: {
          fonts: v2Manifest.theme.fonts,
          colors: { background: "FFFFFF", text: "111111", accent: "6655DD" },
        },
        slides: [{ id: "slide-1", source: fixture }],
      };
      if (isSafeProjectRelativePath(fixture))
        expect(deckManifestV1Schema.parse(manifest).slides[0]!.source).toBe(
          fixture,
        );
      else expect(() => deckManifestV1Schema.parse(manifest)).toThrow();
    }
  });

  it("accepts only PNG, JPEG, and SVG image paths in source image surfaces", () => {
    for (const src of [
      "assets/pixel.png",
      "assets/photo.jpg",
      "assets/photo.jpeg",
      "assets/icon.svg",
      "assets/PHOTO.JPG",
    ])
      expect(safeImageProjectRelativePathSchema.parse(src)).toBe(src);
    for (const src of ["assets/clip.gif", "assets/photo.bmp", "../x.png"])
      expect(() => safeImageProjectRelativePathSchema.parse(src)).toThrow();
    expect(() =>
      slideV1Schema.parse({
        ...v1Slide,
        elements: [
          { id: "gif", type: "image", x: 0, y: 0, w: 1, h: 1, src: "a.gif" },
        ],
      }),
    ).toThrow();
    expect(() =>
      deckManifestSchema.parse({
        ...v2Manifest,
        variables: {
          ...v2Manifest.variables,
          hero: { type: "asset", default: "assets/hero.gif" },
        },
      }),
    ).toThrow();
    expect(() =>
      slideSchema.parse({
        ...v2Slide,
        elements: [{ ...v2Slide.elements[1], src: "assets/hero.tiff" }],
      }),
    ).toThrow();
  });

  it("rejects invalid expression ranges and malformed version dispatch", () => {
    expect(() =>
      slideSchema.parse({
        ...v2Slide,
        elements: [{ ...v2Slide.elements[0], w: -1 }],
      }),
    ).toThrow();
    expect(() => readSlide({ ...v2Slide, schemaVersion: 3 })).toThrow(
      /schemaVersion/,
    );
    expect(() => readSlide({ ...v2Slide, schemaVersion: "2" })).toThrow(
      /schemaVersion/,
    );
    const inherited = Object.create({ schemaVersion: 2 });
    inherited.id = "slide-1";
    inherited.name = "Slide";
    inherited.elements = [];
    expect(() => readSlide(inherited)).toThrow(/own positive integer/);
  });

  it("ships parseable static JSON schema artifacts with resolvable local references", async () => {
    for (const file of schemaFiles) {
      const schema = JSON.parse(
        await readFile(new URL(file, schemaDir), "utf8"),
      ) as { $schema?: string; $id?: string };
      expect(schema.$schema).toContain("json-schema.org");
      expect(schema.$id).toContain(file);
      for (const ref of collectLocalReferences(schema))
        expect(lookupJsonPointer(schema, ref), `${file} ${ref}`).not.toBe(
          undefined,
        );
    }
  });
});
