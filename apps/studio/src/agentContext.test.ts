import { describe, expect, it } from "vitest";
import type {
  CheckReport,
  ResolvedDeckManifest,
  ResolvedSlideDocument,
} from "@hyperslides/core";
import { buildAgentContextV1, slideDiagnostics } from "./agentContext.js";

const manifest: ResolvedDeckManifest = {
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
};

const slide: ResolvedSlideDocument = {
  schemaVersion: 2,
  id: "one",
  name: "One",
  background: { color: "FFFFFF" },
  animations: [],
  elements: [
    {
      id: "image-1",
      type: "image",
      x: 1,
      y: 1,
      w: 2,
      h: 2,
      rotation: 0,
      opacity: 1,
      locked: false,
      decorative: false,
      allowOverlap: false,
      src: "assets/team/photo.png",
      fit: "contain",
      alt: "Photo",
    },
  ],
};

const report: CheckReport = {
  errors: 2,
  warnings: 1,
  diagnostics: [
    { severity: "error", code: "a", message: "A", slideId: "one" },
    {
      severity: "warning",
      code: "b",
      message: "B",
      slideId: "one",
      elementId: "image-1",
    },
    { severity: "error", code: "c", message: "C", slideId: "two" },
  ],
};

describe("AgentContextV1", () => {
  it("builds selected-slide scoped context with stable IDs and relative assets only", () => {
    const context = buildAgentContextV1({
      manifest,
      projectRevision: "project-rev",
      slide,
      slideRevision: "slide-rev",
      sourceVersion: 2,
      resolutionRevision: "resolution-rev",
      bindingPaths: ["elements[0].src"],
      selectedElementId: "image-1",
      diagnostics: report,
    });

    expect(context.kind).toBe("hyperslides.agent-context");
    expect(context.selection).toEqual({ slideId: "one", elementId: "image-1" });
    expect(context.source.element?.id).toBe("image-1");
    const firstElement = context.source.slide.elements[0]!;
    expect(firstElement.type).toBe("image");
    expect(firstElement.type === "image" ? firstElement.src : "").toBe(
      "assets/team/photo.png",
    );
    expect(context.diagnostics.errors).toBe(1);
    expect(context.diagnostics.warnings).toBe(1);
    expect(context.capabilities.patch.path).toBe("/api/v1/slides/one");
    const json = JSON.stringify(context);
    expect(json).not.toContain("/tmp/");
    expect(json).not.toContain("localhost");
    expect(json).not.toContain("base64");
  });

  it("allows null selection and recomputes filtered counts", () => {
    expect(slideDiagnostics(report, "one")).toMatchObject({
      errors: 1,
      warnings: 1,
    });
    const context = buildAgentContextV1({
      manifest,
      projectRevision: "project-rev",
      slide,
      slideRevision: "slide-rev",
      sourceVersion: 2,
      resolutionRevision: "resolution-rev",
      bindingPaths: [],
      selectedElementId: null,
      diagnostics: report,
    });
    expect(context.selection.elementId).toBeNull();
    expect(context.source.element).toBeNull();
  });
});
