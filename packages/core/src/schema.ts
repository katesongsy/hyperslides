export {
  boundsSchema,
  finiteNumberSchema,
  hexColorSchema,
  idSchema,
  isSafeImageProjectRelativePath,
  isSafeProjectRelativePath,
  isSupportedImagePath,
  positiveNumberSchema,
  safeImageProjectRelativePathSchema,
  safeProjectRelativePathSchema,
  type Bounds,
} from "./schema-shared.js";
export * from "./schema-v1.js";
export * from "./schema-v2.js";

export {
  deckManifestV2Schema as deckManifestSchema,
  imageElementV2Schema as imageElementSchema,
  shapeElementV2Schema as shapeElementSchema,
  slideElementV2Schema as slideElementSchema,
  slideV2Schema as slideSchema,
  textElementV2Schema as textElementSchema,
  textStyleV2Schema as textStyleSchema,
} from "./schema-v2.js";
export type {
  DeckManifestV2 as DeckManifest,
  ImageElementV2 as ImageElement,
  ShapeElementV2 as ShapeElement,
  SlideDocumentV2 as SlideDocument,
  SlideElementV2 as SlideElement,
  TextElementV2 as TextElement,
} from "./schema-v2.js";
