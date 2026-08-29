import { expect, it } from "vitest";
import {
  manifestUsesV2OnlyFeatures,
  migrateManifestV1ToV2,
  migrateSlideV1ToV2,
  readManifest,
  readSlide,
  SchemaMigrationRequiredError,
  slideV2ToV1,
} from "./migration.js";

const v1Manifest = {
  schemaVersion: 1 as const,
  id: "deck",
  title: "Deck",
  layout: { width: 10, height: 5.625 },
  theme: {
    fonts: { heading: "Aptos", body: "Aptos" },
    colors: { background: "ffffff", text: "111111", accent: "6655DD" },
  },
  slides: [{ id: "one", source: "slides/one.json" }],
};

const v1Slide = {
  schemaVersion: 1 as const,
  id: "one",
  name: "One",
  background: { color: "ffffff" },
  elements: [
    {
      id: "title",
      type: "text" as const,
      x: 1,
      y: 1,
      w: 4,
      h: 1,
      text: "Literal",
      style: { color: "111111" },
    },
  ],
};

it("migrates v1 deterministically without mutating authored literals", () => {
  const manifestInput = structuredClone(v1Manifest);
  const slideInput = structuredClone(v1Slide);
  const manifest = migrateManifestV1ToV2(manifestInput);
  const slide = migrateSlideV1ToV2(slideInput);
  expect(manifest).toMatchObject({
    schemaVersion: 2,
    variables: {},
    theme: { colors: { surface: "FFFFFF", mutedText: "111111" } },
  });
  expect(slide).toMatchObject({
    schemaVersion: 2,
    background: { color: "FFFFFF" },
    elements: [{ style: { color: "111111" } }],
  });
  expect(manifestInput).toEqual(v1Manifest);
  expect(slideInput).toEqual(v1Slide);
});

it("dispatches mixed versions independently", () => {
  expect(readManifest(v1Manifest)).toMatchObject({
    sourceVersion: 1,
    migrated: true,
  });
  expect(readSlide({ ...v1Slide, schemaVersion: 2 })).toMatchObject({
    sourceVersion: 2,
    migrated: false,
  });
});

it("blocks non-representable v2 content instead of materializing it into v1", () => {
  const v2 = migrateSlideV1ToV2(v1Slide);
  v2.elements[0] = {
    ...v2.elements[0]!,
    type: "text",
    text: { variable: "headline" },
  };
  expect(() => slideV2ToV1(v2)).toThrow(SchemaMigrationRequiredError);
  expect(
    manifestUsesV2OnlyFeatures({
      ...migrateManifestV1ToV2(v1Manifest),
      variables: { headline: { type: "string", default: "Hello" } },
    }),
  ).toBe(true);
});
