import type { DeckManifest, SlideDocument, SlideElement } from "./schema.js";
import {
  summarizeDiagnostics,
  type CheckReport,
  type Diagnostic,
} from "./diagnostics.js";

export interface CheckableSlideEntry {
  referenceId: string;
  source: string;
  slide: SlideDocument;
}

export interface CheckableProject {
  root: string;
  manifest: DeckManifest;
  slides: SlideDocument[];
  slideEntries?: CheckableSlideEntry[];
  slideSources: Record<string, string>;
}

export interface CheckOptions {
  assetExists?: (projectRelativePath: string) => boolean | Promise<boolean>;
}

function overlaps(a: SlideElement, b: SlideElement): boolean {
  if (a.type === "shape" && a.shape === "line") return false;
  if (b.type === "shape" && b.shape === "line") return false;
  return (
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
  );
}

export async function checkProject(
  project: CheckableProject,
  options: CheckOptions = {},
): Promise<CheckReport> {
  const diagnostics: Diagnostic[] = [];
  const slideRefIds = new Set<string>();
  for (const ref of project.manifest.slides) {
    if (slideRefIds.has(ref.id))
      diagnostics.push({
        code: "slide.reference-duplicate",
        severity: "error",
        message: `Duplicate slide reference: ${ref.id}`,
        slideId: ref.id,
      });
    slideRefIds.add(ref.id);
  }

  const entries: CheckableSlideEntry[] =
    project.slideEntries ??
    project.manifest.slides.map((ref, index) => ({
      referenceId: ref.id,
      source: ref.source,
      slide: project.slides[index]!,
    }));
  const documentIds = new Set<string>();

  for (const entry of entries) {
    const slide = entry.slide;
    const filePath = entry.source;
    const slideId = entry.referenceId;
    if (slide.id !== entry.referenceId)
      diagnostics.push({
        code: "slide.id-mismatch",
        severity: "error",
        message: `Slide id ${slide.id} does not match manifest reference ${entry.referenceId}`,
        filePath,
        slideId,
      });
    if (documentIds.has(slide.id))
      diagnostics.push({
        code: "slide.id-duplicate",
        severity: "error",
        message: `Duplicate slide document id: ${slide.id}`,
        filePath,
        slideId,
      });
    documentIds.add(slide.id);

    const ids = new Set<string>();
    for (const element of slide.elements) {
      const bounds = { x: element.x, y: element.y, w: element.w, h: element.h };
      if (ids.has(element.id))
        diagnostics.push({
          code: "element.id-duplicate",
          severity: "error",
          message: `Duplicate element id: ${element.id}`,
          filePath,
          slideId,
          elementId: element.id,
          bounds,
        });
      ids.add(element.id);
      if (
        element.x < 0 ||
        element.y < 0 ||
        element.x + element.w > project.manifest.layout.width ||
        element.y + element.h > project.manifest.layout.height
      ) {
        diagnostics.push({
          code: "element.out-of-bounds",
          severity: "error",
          message: "Element extends outside the slide",
          filePath,
          slideId,
          elementId: element.id,
          bounds,
          hint: "Move or resize the element inside the slide.",
        });
      }
      if (element.type === "text" && (element.style?.fontSize ?? 18) < 12)
        diagnostics.push({
          code: "text.minimum-font-size",
          severity: "warning",
          message: "Text is smaller than 12pt",
          filePath,
          slideId,
          elementId: element.id,
          bounds,
        });
      if (element.type === "image") {
        if (!element.alt?.trim() && !element.decorative)
          diagnostics.push({
            code: "image.alt-missing",
            severity: "warning",
            message: "Image needs alt text or decorative: true",
            filePath,
            slideId,
            elementId: element.id,
            bounds,
          });
        if (options.assetExists && !(await options.assetExists(element.src)))
          diagnostics.push({
            code: "image.asset-missing",
            severity: "error",
            message: `Image asset not found: ${element.src}`,
            filePath,
            slideId,
            elementId: element.id,
            bounds,
          });
      }
    }
    for (let i = 0; i < slide.elements.length; i++) {
      for (let j = i + 1; j < slide.elements.length; j++) {
        const a = slide.elements[i]!;
        const b = slide.elements[j]!;
        if (
          a.allowOverlap ||
          b.allowOverlap ||
          a.decorative ||
          b.decorative ||
          !overlaps(a, b)
        )
          continue;
        diagnostics.push({
          code: "element.overlap",
          severity: "warning",
          message: `${a.id} overlaps ${b.id}`,
          filePath,
          slideId,
          elementId: b.id,
          bounds: { x: b.x, y: b.y, w: b.w, h: b.h },
          hint: "Set allowOverlap when the overlap is intentional.",
        });
      }
    }
  }
  return summarizeDiagnostics(diagnostics);
}
