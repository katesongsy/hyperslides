import { describe, expect, it } from "vitest";
import type { ResolvedProjectSnapshot } from "@hyperslides/core";
import { CheckedExportError, runCheckedExport } from "./export-flow.js";

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value))
    return value;
  for (const item of Object.values(value)) deepFreeze(item);
  return Object.freeze(value);
}

function snapshot(): ResolvedProjectSnapshot {
  return deepFreeze({
    kind: "resolved-project",
    root: "/tmp/hyperslides-test",
    manifest: {
      schemaVersion: 2,
      id: "deck",
      title: "Deck",
      layout: { width: 13.333, height: 7.5 },
      theme: {
        fonts: { heading: "Aptos Display", body: "Aptos" },
        colors: {
          background: "FFFFFF",
          surface: "FFFFFF",
          text: "111111",
          mutedText: "666666",
          accent: "6558D3",
        },
      },
      variables: {},
      slides: [{ id: "one", source: "slides/one.json" }],
    },
    slides: [
      {
        schemaVersion: 2,
        id: "one",
        name: "One",
        background: { color: "FFFFFF" },
        elements: [],
        animations: [],
      },
    ],
    slideEntries: [
      {
        referenceId: "one",
        source: "slides/one.json",
        slide: {
          schemaVersion: 2,
          id: "one",
          name: "One",
          background: { color: "FFFFFF" },
          elements: [],
          animations: [],
        },
      },
    ],
    slideSources: { one: "slides/one.json" },
    sourceRevision: "source",
    resolutionRevision: "resolved",
    effectiveVariables: {},
  });
}

describe("runCheckedExport", () => {
  it("passes the same frozen resolved snapshot to check and export", async () => {
    const resolved = snapshot();
    let checked: unknown;
    let exported: unknown;
    const result = await runCheckedExport(resolved, "/tmp/out.html", {
      check: async (project) => {
        checked = project;
        return { errors: 0, warnings: 0, diagnostics: [] };
      },
      export: async (project, outputFile) => {
        exported = project;
        return {
          outputFile,
          slideCount: project.slides.length,
          elementCount: 0,
          verification: {
            byteLength: 1024,
            selfContained: true,
            embeddedImageCount: 0,
            animationRuntime: "none",
          },
        };
      },
    });

    expect(checked).toBe(resolved);
    expect(exported).toBe(resolved);
    expect(Object.isFrozen(resolved.slides[0]!.background)).toBe(true);
    expect(result.export.slideCount).toBe(1);
  });

  it("does not export when checks have errors", async () => {
    await expect(
      runCheckedExport(snapshot(), "/tmp/out.html", {
        check: async () => ({
          errors: 1,
          warnings: 0,
          diagnostics: [
            {
              severity: "error",
              code: "project.invalid",
              message: "Nope",
            },
          ],
        }),
        export: async () => {
          throw new Error("must not export");
        },
      }),
    ).rejects.toBeInstanceOf(CheckedExportError);
  });
});
