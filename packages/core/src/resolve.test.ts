import { expect, it } from "vitest";
import { SchemaMigrationRequiredError } from "./migration.js";
import {
  parseVariableOverrides,
  ProjectResolutionError,
  resolveProject,
} from "./resolve.js";
import type { CanonicalProjectSnapshot } from "./snapshot.js";
import type { DeckManifestV2, SlideDocumentV2 } from "./schema-v2.js";

const manifest: DeckManifestV2 = {
  schemaVersion: 2,
  id: "deck",
  title: "Deck",
  layout: { width: 10, height: 5.625 },
  theme: {
    fonts: { heading: "Aptos Display", body: "Aptos" },
    colors: {
      background: "FFFFFF",
      surface: "F7F7F7",
      text: "111111",
      mutedText: "666666",
      accent: "6655DD",
    },
  },
  variables: {
    headline: { type: "string", default: "Default" },
    size: { type: "number", default: 24 },
    enabled: { type: "boolean", default: true },
    brand: { type: "color", default: "AA00CC" },
    hero: { type: "asset", default: "assets/default.png" },
  },
  slides: [{ id: "one", source: "slides/one.json" }],
};

const slide: SlideDocumentV2 = {
  schemaVersion: 2,
  id: "one",
  name: "One",
  background: { color: { role: "surface" } },
  animations: [
    {
      id: "title-enter",
      target: "title",
      cue: 0,
      effect: "fade-up",
      duration: { variable: "size" },
    },
  ],
  elements: [
    {
      id: "title",
      type: "text",
      x: 1,
      y: 1,
      w: 4,
      h: 1,
      text: { variable: "headline" },
      style: {
        fontFamily: { role: "heading" },
        fontSize: { variable: "size" },
        color: { variable: "brand" },
        bold: { variable: "enabled" },
      },
    },
    {
      id: "image",
      type: "image",
      x: 6,
      y: 1,
      w: 2,
      h: 2,
      src: { variable: "hero" },
      fit: "cover",
    },
  ],
};

function snapshot(
  sourceVersions: CanonicalProjectSnapshot["sourceVersions"] = {
    manifest: 2,
    slides: { one: 2 },
  },
): CanonicalProjectSnapshot {
  return {
    root: ".",
    manifest,
    slides: [slide],
    slideEntries: [
      { referenceId: "one", source: "slides/one.json", slide, revision: "r1" },
    ],
    slideSources: { one: "slides/one.json" },
    slideRevisions: { one: "r1" },
    revision: "source-revision",
    sourceVersions,
  };
}

it("parses declaration-aware overrides and resolves every variable type", () => {
  const overrides = parseVariableOverrides(
    {
      schemaVersion: 2,
      variables: {
        headline: "Override",
        size: 30,
        enabled: false,
        brand: "00aa00",
        hero: "assets/override.png",
      },
    },
    manifest.variables,
  );
  const resolved = resolveProject(snapshot(), overrides);
  expect(resolved.slides[0]!.background.color).toBe("F7F7F7");
  expect(resolved.slides[0]!.elements[0]).toMatchObject({
    text: "Override",
    style: {
      fontFamily: "Aptos Display",
      fontSize: 30,
      color: "00AA00",
      bold: false,
    },
  });
  expect(resolved.slides[0]!.elements[1]).toMatchObject({
    src: "assets/override.png",
  });
  expect(resolved.slides[0]!.animations).toEqual([
    {
      id: "title-enter",
      target: "title",
      cue: 0,
      effect: "fade-up",
      duration: 30,
      delay: 0,
      ease: "power2.out",
    },
  ]);
  expect(JSON.stringify(resolved.slides)).not.toContain("variable");
  expect(JSON.stringify(resolved.slides)).not.toContain("role");
});

it("rejects unknown keys, wrong types, unsafe assets, and mismatched bindings", () => {
  expect(() =>
    parseVariableOverrides(
      { schemaVersion: 2, variables: { missing: "x" } },
      manifest.variables,
    ),
  ).toThrow(ProjectResolutionError);
  expect(() =>
    parseVariableOverrides(
      { schemaVersion: 2, variables: { size: "large" } },
      manifest.variables,
    ),
  ).toThrow(ProjectResolutionError);
  expect(() =>
    parseVariableOverrides(
      { schemaVersion: 2, variables: { hero: "../secret.png" } },
      manifest.variables,
    ),
  ).toThrow(ProjectResolutionError);
  expect(() =>
    resolveProject({
      ...snapshot(),
      slides: [
        {
          ...slide,
          elements: [
            { ...slide.elements[0]!, type: "text", text: { variable: "size" } },
          ],
        },
      ],
    }),
  ).toThrow(ProjectResolutionError);
});

it("deep-freezes resolved snapshots and separates source and resolution revisions", () => {
  const first = resolveProject(snapshot());
  const second = resolveProject(
    snapshot(),
    parseVariableOverrides(
      { schemaVersion: 2, variables: { headline: "Different" } },
      manifest.variables,
    ),
  );
  expect(first.sourceRevision).toBe(second.sourceRevision);
  expect(first.resolutionRevision).not.toBe(second.resolutionRevision);
  expect(Object.isFrozen(first)).toBe(true);
  expect(Object.isFrozen(first.slides[0]!.elements[0])).toBe(true);
  expect(
    () =>
      ((first.effectiveVariables as Record<string, unknown>).headline =
        "mutate"),
  ).toThrow();
});

it("rejects v2 features or variable files on mixed/v1 projects", () => {
  expect(() =>
    resolveProject(snapshot({ manifest: 1, slides: { one: 2 } })),
  ).toThrow(SchemaMigrationRequiredError);
  expect(() =>
    resolveProject(
      {
        ...snapshot(),
        manifest: { ...manifest, variables: {} },
        sourceVersions: { manifest: 1, slides: { one: 1 } },
      },
      undefined,
      { requestedFeature: "variables-file" },
    ),
  ).toThrow(SchemaMigrationRequiredError);
});
