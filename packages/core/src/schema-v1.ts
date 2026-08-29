import { z } from "zod";
import {
  boundsSchema,
  finiteNumberSchema,
  hexColorSchema,
  idSchema,
  positiveNumberSchema,
  safeImageProjectRelativePathSchema,
  safeProjectRelativePathSchema,
} from "./schema-shared.js";

const safeProjectRelativePathV1Schema = safeProjectRelativePathSchema;
const safeImageProjectRelativePathV1Schema = safeImageProjectRelativePathSchema;

const commonElementV1 = {
  id: idSchema,
  x: finiteNumberSchema,
  y: finiteNumberSchema,
  w: positiveNumberSchema,
  h: positiveNumberSchema,
  rotation: finiteNumberSchema.optional(),
  opacity: z.number().min(0).max(1).optional(),
  locked: z.boolean().optional(),
  decorative: z.boolean().optional(),
  allowOverlap: z.boolean().optional(),
};

export const textStyleV1Schema = z
  .object({
    fontFamily: z.string().min(1).optional(),
    fontSize: z.number().positive().max(400).optional(),
    color: hexColorSchema.optional(),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
    margin: z.number().min(0).optional(),
  })
  .strict();

export const textElementV1Schema = z
  .object({
    ...commonElementV1,
    type: z.literal("text"),
    text: z.string(),
    style: textStyleV1Schema.optional(),
  })
  .strict();

export const shapeElementV1Schema = z
  .object({
    ...commonElementV1,
    type: z.literal("shape"),
    shape: z.enum(["rectangle", "rounded-rectangle", "ellipse", "line"]),
    fill: hexColorSchema.optional(),
    line: z
      .object({
        color: hexColorSchema.optional(),
        width: z.number().min(0).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const imageElementV1Schema = z
  .object({
    ...commonElementV1,
    type: z.literal("image"),
    src: safeImageProjectRelativePathV1Schema,
    fit: z.enum(["contain", "cover", "stretch"]).default("contain"),
    alt: z.string().optional(),
  })
  .strict();

export const slideElementV1Schema = z.discriminatedUnion("type", [
  textElementV1Schema,
  shapeElementV1Schema,
  imageElementV1Schema,
]);

export const slideV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    id: idSchema,
    name: z.string().min(1),
    background: z.object({ color: hexColorSchema }).strict().optional(),
    elements: z.array(slideElementV1Schema),
  })
  .strict();

export const deckManifestV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    id: idSchema,
    title: z.string().min(1),
    layout: z
      .object({ width: positiveNumberSchema, height: positiveNumberSchema })
      .strict(),
    theme: z
      .object({
        fonts: z
          .object({ heading: z.string().min(1), body: z.string().min(1) })
          .strict(),
        colors: z
          .object({
            background: hexColorSchema,
            text: hexColorSchema,
            accent: hexColorSchema,
          })
          .strict(),
      })
      .strict(),
    slides: z
      .array(
        z
          .object({ id: idSchema, source: safeProjectRelativePathV1Schema })
          .strict(),
      )
      .min(1),
  })
  .strict();

export { boundsSchema };
export type DeckManifestV1 = z.infer<typeof deckManifestV1Schema>;
export type SlideDocumentV1 = z.infer<typeof slideV1Schema>;
export type SlideElementV1 = z.infer<typeof slideElementV1Schema>;
export type TextElementV1 = z.infer<typeof textElementV1Schema>;
export type ShapeElementV1 = z.infer<typeof shapeElementV1Schema>;
export type ImageElementV1 = z.infer<typeof imageElementV1Schema>;
