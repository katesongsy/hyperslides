import { z } from "zod";
import {
  boundsSchema,
  hexColorSchema,
  idSchema,
  slideElementSchema,
  slideSchema,
  textStyleSchema,
  type SlideDocument,
} from "./schema.js";

const elementOperationBase = { elementId: idSchema };

export const slideOperationSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("set-element-bounds"),
      ...elementOperationBase,
      bounds: boundsSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("set-text"),
      ...elementOperationBase,
      text: z.string(),
    })
    .strict(),
  z
    .object({
      type: z.literal("patch-text-style"),
      ...elementOperationBase,
      style: textStyleSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("patch-shape-style"),
      ...elementOperationBase,
      fill: hexColorSchema.optional(),
      line: z
        .object({
          color: hexColorSchema.optional(),
          width: z.number().finite().min(0).optional(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("add-element"),
      element: slideElementSchema,
      index: z.number().int().nonnegative().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("remove-element"),
      ...elementOperationBase,
    })
    .strict(),
  z
    .object({
      type: z.literal("reorder-element"),
      ...elementOperationBase,
      toIndex: z.number().int().nonnegative(),
    })
    .strict(),
]);

export const slideOperationsSchema = z.array(slideOperationSchema).max(500);
export const slidePatchRequestSchema = z
  .object({
    expectedRevision: z.string().min(1),
    operations: slideOperationsSchema,
  })
  .strict();
export type SlideOperation = z.infer<typeof slideOperationSchema>;

function elementIndex(slide: SlideDocument, id: string): number {
  const index = slide.elements.findIndex((item) => item.id === id);
  if (index < 0) throw new Error(`Element not found: ${id}`);
  return index;
}

export function applySlideOperation(
  slide: SlideDocument,
  input: SlideOperation | unknown,
): SlideDocument {
  const operation = slideOperationSchema.parse(input);
  const next = structuredClone(slide);
  if (operation.type === "add-element") {
    const element = slideElementSchema.parse(operation.element);
    if (next.elements.some((item) => item.id === element.id))
      throw new Error(`Duplicate element id: ${element.id}`);
    const index =
      operation.index === undefined
        ? next.elements.length
        : Math.min(operation.index, next.elements.length);
    next.elements.splice(index, 0, element);
  } else if (operation.type === "remove-element") {
    next.elements.splice(elementIndex(next, operation.elementId), 1);
  } else if (operation.type === "reorder-element") {
    const index = elementIndex(next, operation.elementId);
    const [element] = next.elements.splice(index, 1);
    if (!element) throw new Error(`Element not found: ${operation.elementId}`);
    next.elements.splice(
      Math.min(operation.toIndex, next.elements.length),
      0,
      element,
    );
  } else {
    const element = next.elements[elementIndex(next, operation.elementId)]!;
    if (operation.type === "set-element-bounds") {
      element.x = operation.bounds.x;
      element.y = operation.bounds.y;
      element.w = operation.bounds.w;
      element.h = operation.bounds.h;
    }
    if (operation.type === "set-text") {
      if (element.type !== "text")
        throw new Error("set-text requires a text element");
      element.text = operation.text;
    }
    if (operation.type === "patch-text-style") {
      if (element.type !== "text")
        throw new Error("patch-text-style requires a text element");
      element.style = { ...element.style, ...operation.style };
    }
    if (operation.type === "patch-shape-style") {
      if (element.type !== "shape")
        throw new Error("patch-shape-style requires a shape element");
      if (operation.fill !== undefined) element.fill = operation.fill;
      if (operation.line !== undefined)
        element.line = { ...element.line, ...operation.line };
    }
  }
  return slideSchema.parse(next);
}

export function applySlideOperations(
  slide: SlideDocument,
  input: SlideOperation[] | unknown,
): SlideDocument {
  const operations = slideOperationsSchema.parse(input);
  return operations.reduce(applySlideOperation, slide);
}
