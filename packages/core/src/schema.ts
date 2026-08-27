import { z } from "zod";

export const hexColorSchema = z
  .string()
  .regex(/^[0-9A-Fa-f]{6}$/, "Expected a six-digit hex color")
  .transform((value) => value.toUpperCase());
export const idSchema = z
  .string()
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/,
    "Use letters, numbers, underscores, or dashes",
  );
const finiteNumber = z.number().finite();
const positiveNumber = finiteNumber.positive();

export const boundsSchema = z
  .object({
    x: finiteNumber,
    y: finiteNumber,
    w: positiveNumber,
    h: positiveNumber,
  })
  .strict();

const commonElement = {
  id: idSchema,
  x: finiteNumber,
  y: finiteNumber,
  w: positiveNumber,
  h: positiveNumber,
  rotation: finiteNumber.optional(),
  opacity: z.number().min(0).max(1).optional(),
  locked: z.boolean().optional(),
  decorative: z.boolean().optional(),
  allowOverlap: z.boolean().optional(),
};

export const textStyleSchema = z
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

export const textElementSchema = z
  .object({
    ...commonElement,
    type: z.literal("text"),
    text: z.string(),
    style: textStyleSchema.optional(),
  })
  .strict();

export const shapeElementSchema = z
  .object({
    ...commonElement,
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

export const imageElementSchema = z
  .object({
    ...commonElement,
    type: z.literal("image"),
    src: z
      .string()
      .min(1)
      .refine(
        (value) =>
          !value.startsWith("/") &&
          !value.includes("..") &&
          !/^[A-Za-z]:/.test(value),
        "Asset path must be project-relative",
      ),
    fit: z.enum(["contain", "cover", "stretch"]).default("contain"),
    alt: z.string().optional(),
  })
  .strict();

export const slideElementSchema = z.discriminatedUnion("type", [
  textElementSchema,
  shapeElementSchema,
  imageElementSchema,
]);

export const slideSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: idSchema,
    name: z.string().min(1),
    background: z.object({ color: hexColorSchema }).strict().optional(),
    elements: z.array(slideElementSchema),
  })
  .strict();

export const deckManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: idSchema,
    title: z.string().min(1),
    layout: z
      .object({ width: positiveNumber, height: positiveNumber })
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
          .object({
            id: idSchema,
            source: z
              .string()
              .min(1)
              .refine(
                (value) =>
                  !value.startsWith("/") &&
                  !value.includes("..") &&
                  !/^[A-Za-z]:/.test(value),
                "Slide source must be project-relative",
              ),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export type DeckManifest = z.infer<typeof deckManifestSchema>;
export type SlideDocument = z.infer<typeof slideSchema>;
export type SlideElement = z.infer<typeof slideElementSchema>;
export type TextElement = z.infer<typeof textElementSchema>;
export type ShapeElement = z.infer<typeof shapeElementSchema>;
export type ImageElement = z.infer<typeof imageElementSchema>;
export type Bounds = z.infer<typeof boundsSchema>;
