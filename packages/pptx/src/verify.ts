import { readFile } from "node:fs/promises";
import { posix } from "node:path";
import JSZip from "jszip";
import { XMLParser, XMLValidator } from "fast-xml-parser";

export interface SlideObjectExpectation {
  textObjects: number;
  shapeObjects: number;
  imageObjects: number;
}

export interface VerificationExpectations {
  slides: SlideObjectExpectation[];
}

export interface VerifiedSlideObjects extends SlideObjectExpectation {
  path: string;
}

export interface PackageVerification {
  valid: true;
  slideCount: number;
  textObjectCount: number;
  shapeObjectCount: number;
  imageObjectCount: number;
  relationshipCount: number;
  slides: VerifiedSlideObjects[];
}

function sourcePartForRelationships(path: string): string {
  if (path === "_rels/.rels") return "";
  const marker = "/_rels/";
  if (!path.includes(marker)) return "";
  const [prefix, name] = path.split(marker) as [string, string];
  return posix.join(prefix, name.replace(/\.rels$/, ""));
}

function resolveRelationshipTarget(source: string, target: string): string {
  const withoutFragment = target.split("#", 1)[0]!;
  const resolved = withoutFragment.startsWith("/")
    ? posix.normalize(withoutFragment.slice(1))
    : posix.normalize(
        posix.join(source ? posix.dirname(source) : "", withoutFragment),
      );
  if (!resolved || resolved === ".." || resolved.startsWith("../"))
    throw new Error(`Invalid PPTX relationship target: ${target}`);
  return resolved;
}

function countSlideObjects(xml: string): SlideObjectExpectation {
  const shapeBlocks = xml.match(/<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>/g) ?? [];
  const textObjects = shapeBlocks.filter((block) =>
    /<p:txBody(?:\s|>)/.test(block),
  ).length;
  const plainShapes = shapeBlocks.length - textObjects;
  const connectorShapes = (xml.match(/<p:cxnSp(?:\s[^>]*)?>/g) ?? []).length;
  const imageObjects = (xml.match(/<p:pic(?:\s[^>]*)?>/g) ?? []).length;
  return {
    textObjects,
    shapeObjects: plainShapes + connectorShapes,
    imageObjects,
  };
}

function assertObjectCounts(
  path: string,
  actual: SlideObjectExpectation,
  expected: SlideObjectExpectation,
): void {
  for (const key of ["textObjects", "shapeObjects", "imageObjects"] as const) {
    if (actual[key] !== expected[key])
      throw new Error(
        `Invalid PPTX: ${path} expected ${expected[key]} ${key}, found ${actual[key]}`,
      );
  }
}

export async function verifyPptx(
  file: string,
  expected: VerificationExpectations,
): Promise<PackageVerification> {
  const zip = await JSZip.loadAsync(await readFile(file));
  for (const required of [
    "[Content_Types].xml",
    "_rels/.rels",
    "ppt/presentation.xml",
    "ppt/_rels/presentation.xml.rels",
  ]) {
    if (!zip.file(required))
      throw new Error(`Invalid PPTX: missing ${required}`);
  }
  const slidePaths = Object.keys(zip.files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
    .sort((a, b) => {
      const number = (path: string) =>
        Number(path.match(/slide(\d+)\.xml$/)?.[1]);
      return number(a) - number(b);
    });
  if (slidePaths.length !== expected.slides.length)
    throw new Error(
      `Invalid PPTX: expected ${expected.slides.length} slides, found ${slidePaths.length}`,
    );

  let relationshipCount = 0;
  const parser = new XMLParser({ ignoreAttributes: false });
  const verifiedSlides: VerifiedSlideObjects[] = [];
  for (const path of Object.keys(zip.files).filter(
    (item) => item.endsWith(".xml") || item.endsWith(".rels"),
  )) {
    const entry = zip.file(path);
    if (!entry) continue;
    const xml = await entry.async("string");
    const validation = XMLValidator.validate(xml);
    if (validation !== true) throw new Error(`Invalid XML in ${path}`);
    parser.parse(xml);

    const slideIndex = slidePaths.indexOf(path);
    if (slideIndex >= 0) {
      const actual = countSlideObjects(xml);
      assertObjectCounts(path, actual, expected.slides[slideIndex]!);
      verifiedSlides.push({ path, ...actual });
    }

    if (path.endsWith(".rels")) {
      const source = sourcePartForRelationships(path);
      for (const match of xml.matchAll(
        /<Relationship\b[^>]*\bTarget=(?:"([^"]+)"|'([^']+)')[^>]*>/g,
      )) {
        relationshipCount++;
        const target = match[1] ?? match[2]!;
        const tag = match[0];
        if (/TargetMode=(?:"External"|'External')/.test(tag)) continue;
        const resolved = resolveRelationshipTarget(source, target);
        const targetEntry = zip.files[resolved];
        if (!targetEntry || targetEntry.dir)
          throw new Error(`Invalid PPTX relationship: ${path} -> ${target}`);
      }
    }
  }

  const textObjectCount = verifiedSlides.reduce(
    (sum, slide) => sum + slide.textObjects,
    0,
  );
  const shapeObjectCount = verifiedSlides.reduce(
    (sum, slide) => sum + slide.shapeObjects,
    0,
  );
  const imageObjectCount = verifiedSlides.reduce(
    (sum, slide) => sum + slide.imageObjects,
    0,
  );
  return {
    valid: true,
    slideCount: slidePaths.length,
    textObjectCount,
    shapeObjectCount,
    imageObjectCount,
    relationshipCount,
    slides: verifiedSlides,
  };
}
