import { z } from "zod";
import {
  finiteNumberSchema,
  hexColorSchema,
  idSchema,
  positiveNumberSchema,
  safeImageProjectRelativePathSchema,
  safeProjectRelativePathSchema,
} from "./schema-shared.js";

export const CURRENT_SCHEMA_VERSION = 2 as const;

export const themeColorRoleSchema = z.enum([
  "background",
  "surface",
  "text",
  "mutedText",
  "accent",
]);
export const themeFontRoleSchema = z.enum(["heading", "body"]);
export const themeColorReferenceSchema = z
  .object({ role: themeColorRoleSchema })
  .strict();
export const themeFontReferenceSchema = z
  .object({ role: themeFontRoleSchema })
  .strict();
export const variableBindingSchema = z.object({ variable: idSchema }).strict();

export const numberExpressionSchema = <T extends z.ZodTypeAny>(literal: T) =>
  z.union([literal, variableBindingSchema]);
export const booleanExpressionSchema = z.union([
  z.boolean(),
  variableBindingSchema,
]);
export const stringExpressionSchema = z.union([
  z.string(),
  variableBindingSchema,
]);
export const nonemptyStringExpressionSchema = z.union([
  z.string().min(1),
  variableBindingSchema,
]);
export const colorExpressionSchema = z.union([
  hexColorSchema,
  themeColorReferenceSchema,
  variableBindingSchema,
]);
export const fontExpressionSchema = z.union([
  z.string().min(1),
  themeFontReferenceSchema,
  variableBindingSchema,
]);
export const assetExpressionSchema = z.union([
  safeImageProjectRelativePathSchema,
  variableBindingSchema,
]);

export const variableDefinitionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("string"),
      default: z.string(),
      description: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("number"),
      default: finiteNumberSchema,
      description: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("boolean"),
      default: z.boolean(),
      description: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("color"),
      default: hexColorSchema,
      description: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("asset"),
      default: safeImageProjectRelativePathSchema,
      description: z.string().optional(),
    })
    .strict(),
]);

export const variablesFileV2Schema = z
  .object({
    schemaVersion: z.literal(2),
    variables: z.record(
      idSchema,
      z.union([z.string(), finiteNumberSchema, z.boolean()]),
    ),
  })
  .strict();

const commonElementV2 = {
  id: idSchema,
  x: numberExpressionSchema(finiteNumberSchema),
  y: numberExpressionSchema(finiteNumberSchema),
  w: numberExpressionSchema(positiveNumberSchema),
  h: numberExpressionSchema(positiveNumberSchema),
  rotation: numberExpressionSchema(finiteNumberSchema).optional(),
  opacity: numberExpressionSchema(z.number().finite().min(0).max(1)).optional(),
  locked: booleanExpressionSchema.optional(),
  decorative: booleanExpressionSchema.optional(),
  allowOverlap: booleanExpressionSchema.optional(),
};

export const textStyleV2Schema = z
  .object({
    fontFamily: fontExpressionSchema.optional(),
    fontSize: numberExpressionSchema(
      z.number().finite().positive().max(400),
    ).optional(),
    color: colorExpressionSchema.optional(),
    bold: booleanExpressionSchema.optional(),
    italic: booleanExpressionSchema.optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
    margin: numberExpressionSchema(z.number().finite().min(0)).optional(),
  })
  .strict();

export const textElementV2Schema = z
  .object({
    ...commonElementV2,
    type: z.literal("text"),
    text: stringExpressionSchema,
    style: textStyleV2Schema.optional(),
  })
  .strict();

export const shapeLineV2Schema = z
  .object({
    color: colorExpressionSchema.optional(),
    width: numberExpressionSchema(z.number().finite().min(0)).optional(),
  })
  .strict();

export const shapeElementV2Schema = z
  .object({
    ...commonElementV2,
    type: z.literal("shape"),
    shape: z.enum(["rectangle", "rounded-rectangle", "ellipse", "line"]),
    fill: colorExpressionSchema.optional(),
    line: shapeLineV2Schema.optional(),
  })
  .strict();

export const imageElementV2Schema = z
  .object({
    ...commonElementV2,
    type: z.literal("image"),
    src: assetExpressionSchema,
    fit: z.enum(["contain", "cover", "stretch"]).default("contain"),
    alt: stringExpressionSchema.optional(),
  })
  .strict();

export const slideElementV2Schema = z.discriminatedUnion("type", [
  textElementV2Schema,
  shapeElementV2Schema,
  imageElementV2Schema,
]);

export const animationEffectSchema = z.enum([
  "fade-in",
  "fade-up",
  "fade-down",
  "slide-left",
  "slide-right",
  "scale-in",
]);
export const animationEaseSchema = z.enum([
  "none",
  "power1.out",
  "power2.out",
  "power3.out",
  "back.out(1.7)",
]);
export const slideAnimationV2Schema = z
  .object({
    id: idSchema,
    target: idSchema,
    cue: z.number().int().nonnegative().max(1000),
    effect: animationEffectSchema,
    duration: numberExpressionSchema(
      z.number().finite().min(0.01).max(60),
    ).optional(),
    delay: numberExpressionSchema(
      z.number().finite().min(0).max(60),
    ).optional(),
    ease: animationEaseSchema.optional(),
  })
  .strict();

export const slideV2Schema = z
  .object({
    schemaVersion: z.literal(2),
    id: idSchema,
    name: z.string().min(1),
    background: z.object({ color: colorExpressionSchema }).strict().optional(),
    elements: z.array(slideElementV2Schema),
    animations: z.array(slideAnimationV2Schema).optional(),
  })
  .strict();

export const deckManifestV2Schema = z
  .object({
    schemaVersion: z.literal(2),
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
            surface: hexColorSchema,
            text: hexColorSchema,
            mutedText: hexColorSchema,
            accent: hexColorSchema,
          })
          .strict(),
      })
      .strict(),
    variables: z.record(idSchema, variableDefinitionSchema),
    slides: z
      .array(
        z
          .object({ id: idSchema, source: safeProjectRelativePathSchema })
          .strict(),
      )
      .min(1),
  })
  .strict();

const resolvedCommonElement = {
  id: idSchema,
  x: finiteNumberSchema,
  y: finiteNumberSchema,
  w: positiveNumberSchema,
  h: positiveNumberSchema,
  rotation: finiteNumberSchema,
  opacity: z.number().finite().min(0).max(1),
  locked: z.boolean(),
  decorative: z.boolean(),
  allowOverlap: z.boolean(),
};

export const resolvedTextStyleSchema = z
  .object({
    fontFamily: z.string().min(1),
    fontSize: z.number().finite().positive().max(400),
    color: hexColorSchema,
    bold: z.boolean(),
    italic: z.boolean(),
    align: z.enum(["left", "center", "right"]),
    verticalAlign: z.enum(["top", "middle", "bottom"]),
    margin: z.number().finite().min(0),
  })
  .strict();

export const resolvedTextElementSchema = z
  .object({
    ...resolvedCommonElement,
    type: z.literal("text"),
    text: z.string(),
    style: resolvedTextStyleSchema,
  })
  .strict();
export const resolvedShapeElementSchema = z
  .object({
    ...resolvedCommonElement,
    type: z.literal("shape"),
    shape: z.enum(["rectangle", "rounded-rectangle", "ellipse", "line"]),
    fill: hexColorSchema.optional(),
    line: z
      .object({ color: hexColorSchema, width: z.number().finite().min(0) })
      .strict(),
  })
  .strict();
export const resolvedImageElementSchema = z
  .object({
    ...resolvedCommonElement,
    type: z.literal("image"),
    src: safeImageProjectRelativePathSchema,
    fit: z.enum(["contain", "cover", "stretch"]),
    alt: z.string().optional(),
  })
  .strict();
export const resolvedSlideElementSchema = z.discriminatedUnion("type", [
  resolvedTextElementSchema,
  resolvedShapeElementSchema,
  resolvedImageElementSchema,
]);
export const resolvedSlideAnimationSchema = z
  .object({
    id: idSchema,
    target: idSchema,
    cue: z.number().int().nonnegative().max(1000),
    effect: animationEffectSchema,
    duration: z.number().finite().min(0.01).max(60),
    delay: z.number().finite().min(0).max(60),
    ease: animationEaseSchema,
  })
  .strict();
export const resolvedSlideV2Schema = z
  .object({
    schemaVersion: z.literal(2),
    id: idSchema,
    name: z.string().min(1),
    background: z.object({ color: hexColorSchema }).strict(),
    elements: z.array(resolvedSlideElementSchema),
    animations: z.array(resolvedSlideAnimationSchema),
  })
  .strict();

export type VariableDefinition = z.infer<typeof variableDefinitionSchema>;
export type VariablesFileV2 = z.infer<typeof variablesFileV2Schema>;
export type ThemeColorRole = z.infer<typeof themeColorRoleSchema>;
export type ThemeFontRole = z.infer<typeof themeFontRoleSchema>;
export type VariableBinding = z.infer<typeof variableBindingSchema>;
export type ColorExpression = z.infer<typeof colorExpressionSchema>;
export type FontExpression = z.infer<typeof fontExpressionSchema>;
export type DeckManifestV2 = z.infer<typeof deckManifestV2Schema>;
export type SlideDocumentV2 = z.infer<typeof slideV2Schema>;
export type SlideElementV2 = z.infer<typeof slideElementV2Schema>;
export type SlideAnimationV2 = z.infer<typeof slideAnimationV2Schema>;
export type ResolvedSlideAnimation = z.infer<
  typeof resolvedSlideAnimationSchema
>;
export type TextElementV2 = z.infer<typeof textElementV2Schema>;
export type ShapeElementV2 = z.infer<typeof shapeElementV2Schema>;
export type ImageElementV2 = z.infer<typeof imageElementV2Schema>;
export type TextStyleV2 = z.infer<typeof textStyleV2Schema>;
export type ResolvedDeckManifest = DeckManifestV2;
export type ResolvedSlideDocument = z.infer<typeof resolvedSlideV2Schema>;
export type ResolvedSlideElement = z.infer<typeof resolvedSlideElementSchema>;
export type ResolvedTextElement = z.infer<typeof resolvedTextElementSchema>;
export type ResolvedShapeElement = z.infer<typeof resolvedShapeElementSchema>;
export type ResolvedImageElement = z.infer<typeof resolvedImageElementSchema>;
