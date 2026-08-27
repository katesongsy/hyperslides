import { randomUUID } from "node:crypto";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  assertProjectIdentity,
  type ProjectSnapshot,
} from "@hyperslides/core/node";
import type { SlideElement } from "@hyperslides/core";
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
  element: SlideElement,
  project: ProjectSnapshot,
): void {
  const transparency = Math.round((1 - (element.opacity ?? 1)) * 100);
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
      fontFace: style?.fontFamily ?? project.manifest.theme.fonts.body,
      fontSize: style?.fontSize ?? 18,
      color: style?.color ?? project.manifest.theme.colors.text,
      bold: style?.bold,
      italic: style?.italic,
      align: style?.align,
      valign: style?.verticalAlign === "middle" ? "mid" : style?.verticalAlign,
      margin: style?.margin ?? 0,
      transparency,
      breakLine: false,
    });
    return;
  }
  if (element.type === "shape") {
    const line = {
      color: element.line?.color ?? project.manifest.theme.colors.text,
      width: element.line?.width ?? 1,
      transparency,
    };
    slide.addShape(shapeType(pptx, element.shape), {
      ...base,
      fill:
        element.shape === "line"
          ? undefined
          : {
              color: element.fill ?? project.manifest.theme.colors.accent,
              transparency,
            },
      line,
    });
    return;
  }
  slide.addImage({
    path: resolve(project.root, element.src),
    ...base,
    altText: element.alt,
    transparency,
    sizing:
      element.fit === "stretch"
        ? undefined
        : { type: element.fit, w: element.w, h: element.h },
  });
}

export async function exportProject(
  project: ProjectSnapshot,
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
  for (const sourceSlide of project.slides) {
    const slide = pptx.addSlide();
    slide.background = {
      color:
        sourceSlide.background?.color ??
        project.manifest.theme.colors.background,
    };
    for (const element of sourceSlide.elements)
      addElement(pptx, slide, element, project);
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
