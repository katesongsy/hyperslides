import { contrastRatio, minimumTextContrast } from "./contrast.js";
import {
  summarizeDiagnostics,
  type CheckReport,
  type Diagnostic,
} from "./diagnostics.js";
import { isSupportedImagePath, type Bounds } from "./schema-shared.js";
import type {
  ResolvedProjectSnapshot,
  ResolvedProjectSlideEntry,
} from "./snapshot.js";
import type { ResolvedSlideElement, ResolvedTextElement } from "./schema-v2.js";

export interface CheckOptions {
  assetExists?: (projectRelativePath: string) => boolean | Promise<boolean>;
}

function boundsOf(element: ResolvedSlideElement): Bounds {
  return { x: element.x, y: element.y, w: element.w, h: element.h };
}

function overlaps(a: ResolvedSlideElement, b: ResolvedSlideElement): boolean {
  if (a.type === "shape" && a.shape === "line") return false;
  if (b.type === "shape" && b.shape === "line") return false;
  return (
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
  );
}

function contains(container: Bounds, item: Bounds): boolean {
  return (
    container.x <= item.x &&
    container.y <= item.y &&
    container.x + container.w >= item.x + item.w &&
    container.y + container.h >= item.y + item.h
  );
}

function provableBackgroundColor(
  elements: readonly ResolvedSlideElement[],
  text: ResolvedTextElement,
  index: number,
  slideBackground: string,
): string | undefined {
  for (const higher of elements.slice(index + 1)) {
    if (overlaps(text, higher)) return undefined;
  }

  let background = slideBackground;
  let ambiguous = false;
  for (let candidateIndex = 0; candidateIndex < index; candidateIndex++) {
    const candidate = elements[candidateIndex]!;
    if (!overlaps(text, candidate)) continue;
    if (
      candidate.type === "shape" &&
      candidate.shape === "rectangle" &&
      candidate.rotation === 0 &&
      candidate.opacity === 1 &&
      candidate.fill &&
      contains(boundsOf(candidate), boundsOf(text)) &&
      (candidate.line.width === 0 || candidate.line.color === candidate.fill)
    ) {
      background = candidate.fill;
      ambiguous = false;
    } else {
      ambiguous = true;
    }
  }
  return ambiguous ? undefined : background;
}

function addContrastDiagnostic(
  diagnostics: Diagnostic[],
  entry: ResolvedProjectSlideEntry,
  slideElements: readonly ResolvedSlideElement[],
  slideBackground: string,
  element: ResolvedTextElement,
  index: number,
): void {
  if (element.decorative || element.rotation !== 0 || element.opacity !== 1)
    return;
  const background = provableBackgroundColor(
    slideElements,
    element,
    index,
    slideBackground,
  );
  if (!background) return;
  const ratio = contrastRatio(element.style.color, background);
  const minimum = minimumTextContrast(
    element.style.fontSize,
    element.style.bold,
  );
  if (ratio < minimum)
    diagnostics.push({
      code: "text.contrast-minimum",
      severity: "warning",
      message: `Text contrast ${ratio.toFixed(2)}:1 is below ${minimum.toFixed(1)}:1`,
      filePath: entry.source,
      slideId: entry.referenceId,
      elementId: element.id,
      bounds: boundsOf(element),
      hint: "Increase contrast between the text color and its provable background.",
    });
}

export async function checkProject(
  project: ResolvedProjectSnapshot,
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

  const documentIds = new Set<string>();
  for (const entry of project.slideEntries) {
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
    for (const [index, element] of slide.elements.entries()) {
      const bounds = boundsOf(element);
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
      if (element.type === "text") {
        if (element.style.fontSize < 12)
          diagnostics.push({
            code: "text.minimum-font-size",
            severity: "warning",
            message: "Text is smaller than 12pt",
            filePath,
            slideId,
            elementId: element.id,
            bounds,
          });
        addContrastDiagnostic(
          diagnostics,
          entry,
          slide.elements,
          slide.background.color,
          element,
          index,
        );
      }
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
        if (!isSupportedImagePath(element.src))
          diagnostics.push({
            code: "image.format-unsupported",
            severity: "error",
            message: `Unsupported image format: ${element.src}. Supported formats are PNG, JPEG, and SVG.`,
            filePath,
            slideId,
            elementId: element.id,
            bounds,
          });
        else if (
          options.assetExists &&
          !(await options.assetExists(element.src))
        )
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
    const animationIds = new Set<string>();
    for (const animation of slide.animations) {
      if (animationIds.has(animation.id))
        diagnostics.push({
          code: "animation.id-duplicate",
          severity: "error",
          message: `Duplicate animation id: ${animation.id}`,
          filePath,
          slideId,
        });
      animationIds.add(animation.id);
      if (!ids.has(animation.target))
        diagnostics.push({
          code: "animation.target-missing",
          severity: "error",
          message: `Animation target not found: ${animation.target}`,
          filePath,
          slideId,
          elementId: animation.target,
          hint: "Set target to an element id on the same slide.",
        });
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
          bounds: boundsOf(b),
          hint: "Set allowOverlap when the overlap is intentional.",
        });
      }
    }
  }
  return summarizeDiagnostics(diagnostics);
}
