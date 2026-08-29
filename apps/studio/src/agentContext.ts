import {
  slideOperationCapabilities,
  type CheckReport,
  type Diagnostic,
  type ResolvedDeckManifest,
  type ResolvedSlideDocument,
  type ResolvedSlideElement,
} from "@hyperslides/core";

export interface AgentContextV1 {
  kind: "hyperslides.agent-context";
  schemaVersion: 1;
  project: {
    id: string;
    title: string;
    projectRevision: string;
  };
  selection: {
    slideId: string;
    elementId: string | null;
  };
  source: {
    slideRevision: string;
    sourceVersion: 1 | 2;
    resolutionRevision: string;
    bindingPaths: string[];
    slide: ResolvedSlideDocument;
    element: ResolvedSlideElement | null;
  };
  design: {
    layout: ResolvedDeckManifest["layout"];
    theme: ResolvedDeckManifest["theme"];
  };
  capabilities: {
    apiVersion: "v1";
    patch: { method: "PATCH"; path: string; expectedRevision: string };
    preflight: { method: "POST"; path: string };
    migrate: { command: "hyperslides migrate <directory>" };
    operations: typeof slideOperationCapabilities;
  };
  diagnostics: {
    errors: number;
    warnings: number;
    items: Diagnostic[];
  };
  assetPolicy: {
    contentsIncluded: false;
    referencesAreProjectRelativePaths: true;
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function slideDiagnostics(report: CheckReport, slideId: string) {
  const items = report.diagnostics.filter((item) => item.slideId === slideId);
  return {
    items: clone(items),
    errors: items.filter((item) => item.severity === "error").length,
    warnings: items.filter((item) => item.severity === "warning").length,
  };
}

export function buildAgentContextV1(options: {
  manifest: ResolvedDeckManifest;
  projectRevision: string;
  slide: ResolvedSlideDocument;
  slideRevision: string;
  sourceVersion: 1 | 2;
  resolutionRevision: string;
  bindingPaths: string[];
  selectedElementId?: string | null;
  diagnostics: CheckReport;
}): AgentContextV1 {
  const selectedElement = options.selectedElementId
    ? (options.slide.elements.find(
        (item) => item.id === options.selectedElementId,
      ) ?? null)
    : null;
  const filteredDiagnostics = slideDiagnostics(
    options.diagnostics,
    options.slide.id,
  );
  return {
    kind: "hyperslides.agent-context",
    schemaVersion: 1,
    project: {
      id: options.manifest.id,
      title: options.manifest.title,
      projectRevision: options.projectRevision,
    },
    selection: {
      slideId: options.slide.id,
      elementId: selectedElement?.id ?? null,
    },
    source: {
      slideRevision: options.slideRevision,
      sourceVersion: options.sourceVersion,
      resolutionRevision: options.resolutionRevision,
      bindingPaths: [...options.bindingPaths],
      slide: clone(options.slide),
      element: selectedElement ? clone(selectedElement) : null,
    },
    design: {
      layout: clone(options.manifest.layout),
      theme: clone(options.manifest.theme),
    },
    capabilities: {
      apiVersion: "v1",
      patch: {
        method: "PATCH",
        path: `/api/v1/slides/${encodeURIComponent(options.slide.id)}`,
        expectedRevision: options.slideRevision,
      },
      preflight: {
        method: "POST",
        path: `/api/v1/slides/${encodeURIComponent(options.slide.id)}/preflight`,
      },
      migrate: { command: "hyperslides migrate <directory>" },
      operations: slideOperationCapabilities,
    },
    diagnostics: filteredDiagnostics,
    assetPolicy: {
      contentsIncluded: false,
      referencesAreProjectRelativePaths: true,
    },
  };
}
