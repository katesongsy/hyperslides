import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  assertProjectIdentity,
  isSupportedImagePath,
  type ResolvedProjectSnapshot,
  type ResolvedSlideElement,
} from "@hyperslides/core";
import { resolveExistingInside } from "@hyperslides/core/node";
import { verifyPptx, type PackageVerification } from "./verify.js";

export interface ExportResult {
  outputFile: string;
  slideCount: number;
  elementCount: number;
  verification: PackageVerification;
}

interface SlideWriter {
  background: { color: string };
  addText(text: string, options: Record<string, unknown>): void;
  addShape(type: string, options: Record<string, unknown>): void;
  addImage(options: Record<string, unknown>): void;
}

interface PresentationWriter {
  author: string;
  subject: string;
  title: string;
  company: string;
  lang: string;
  layout: string;
  ShapeType: Record<string, string>;
  defineLayout(options: { name: string; width: number; height: number }): void;
  addSlide(): SlideWriter;
  writeFile(options: { fileName: string }): Promise<unknown>;
}

function shapeType(pptx: PresentationWriter, shape: string): string {
  if (shape === "rounded-rectangle") return pptx.ShapeType.roundRect!;
  if (shape === "ellipse") return pptx.ShapeType.ellipse!;
  if (shape === "line") return pptx.ShapeType.line!;
  return pptx.ShapeType.rect!;
}

function addElement(
  pptx: PresentationWriter,
  slide: SlideWriter,
  element: ResolvedSlideElement,
  assetPaths: ReadonlyMap<string, string>,
): void {
  const transparency = Math.round((1 - element.opacity) * 100);
  const base = {
    x: element.x,
    y: element.y,
    w: element.w,
    h: element.h,
    rotate: element.rotation,
  };
  if (element.type === "text") {
    const style = element.style;
    slide.addText(element.text, {
      ...base,
      fontFace: style.fontFamily,
      fontSize: style.fontSize,
      color: style.color,
      bold: style.bold,
      italic: style.italic,
      align: style.align,
      valign: style.verticalAlign === "middle" ? "mid" : style.verticalAlign,
      margin: style.margin,
      transparency,
      breakLine: false,
    });
    return;
  }
  if (element.type === "shape") {
    const line = {
      color: element.line.color,
      width: element.line.width,
      transparency,
    };
    slide.addShape(shapeType(pptx, element.shape), {
      ...base,
      fill:
        element.shape === "line" || !element.fill
          ? undefined
          : {
              color: element.fill,
              transparency,
            },
      line,
    });
    return;
  }
  const path = assetPaths.get(element.src);
  if (!path) throw new Error(`Export asset was not resolved: ${element.src}`);
  slide.addImage({
    path,
    ...base,
    altText: element.alt,
    transparency,
    sizing:
      element.fit === "stretch"
        ? undefined
        : { type: element.fit, w: element.w, h: element.h },
  });
}

async function resolveExportAssetPaths(
  project: ResolvedProjectSnapshot,
): Promise<Map<string, string>> {
  const paths = new Map<string, string>();
  for (const slide of project.slides) {
    for (const element of slide.elements) {
      if (element.type !== "image" || paths.has(element.src)) continue;
      if (!isSupportedImagePath(element.src))
        throw new Error(
          `Unsupported image format: ${element.src}. Supported formats are PNG, JPEG, and SVG.`,
        );
      const file = await resolveExistingInside(project.root, element.src);
      const info = await stat(file);
      if (!info.isFile())
        throw new Error(`Export asset is not a regular file: ${element.src}`);
      paths.set(element.src, file);
    }
  }
  return paths;
}

export async function exportProject(
  project: ResolvedProjectSnapshot,
  outputFile: string,
): Promise<ExportResult> {
  assertProjectIdentity(project);
  const module = await import("pptxgenjs");
  const Constructor = module.default as unknown as new () => PresentationWriter;
  const pptx = new Constructor();
  pptx.author = "HyperSlides";
  pptx.subject = project.manifest.title;
  pptx.title = project.manifest.title;
  pptx.company = "HyperSlides";
  pptx.lang = "en-US";
  pptx.defineLayout({
    name: "HYPERSLIDES",
    width: project.manifest.layout.width,
    height: project.manifest.layout.height,
  });
  pptx.layout = "HYPERSLIDES";
  const assetPaths = await resolveExportAssetPaths(project);
  for (const sourceSlide of project.slides) {
    const slide = pptx.addSlide();
    slide.background = { color: sourceSlide.background.color };
    for (const element of sourceSlide.elements)
      addElement(pptx, slide, element, assetPaths);
  }
  const absolute = resolve(outputFile);
  await mkdir(dirname(absolute), { recursive: true });
  const temporary = `${absolute}.${process.pid}.${randomUUID()}.tmp.pptx`;
  try {
    await pptx.writeFile({ fileName: temporary });
    const verification = await verifyPptx(temporary, {
      slides: project.slides.map((slide) => ({
        textObjects: slide.elements.filter((item) => item.type === "text")
          .length,
        shapeObjects: slide.elements.filter((item) => item.type === "shape")
          .length,
        imageObjects: slide.elements.filter((item) => item.type === "image")
          .length,
      })),
    });
    await rename(temporary, absolute);
    return {
      outputFile: absolute,
      slideCount: project.slides.length,
      elementCount: project.slides.reduce(
        (count, slide) => count + slide.elements.length,
        0,
      ),
      verification,
    };
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
