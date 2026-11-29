import { z, ZodError } from "zod";
import { boundsSchema, idSchema, type Bounds } from "./schema-shared.js";
import {
  animationEffectSchema,
  colorExpressionSchema,
  shapeLineV2Schema,
  slideAnimationV2Schema,
  slideElementV2Schema,
  slideV2Schema,
  textStyleV2Schema,
  type SlideDocumentV2,
  type SlideElementV2,
} from "./schema-v2.js";

const elementOperationBase = { elementId: idSchema };
const shapeStyleSchema = z
  .object({
    fill: colorExpressionSchema.optional(),
    line: shapeLineV2Schema.optional(),
  })
  .strict();

export const slideOperationSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("add-animation"),
      animation: slideAnimationV2Schema,
      index: z.number().int().nonnegative().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("remove-animation"),
      animationId: idSchema,
      expectedAnimation: slideAnimationV2Schema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("set-animation-effect"),
      animationId: idSchema,
      effect: animationEffectSchema,
      expectedEffect: animationEffectSchema.optional(),
    })
    .strict(),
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
      style: textStyleV2Schema,
    })
    .strict(),
  z
    .object({
      type: z.literal("set-text-style"),
      ...elementOperationBase,
      style: textStyleV2Schema.nullable(),
      expectedCurrentStyle: textStyleV2Schema.nullable().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("patch-shape-style"),
      ...elementOperationBase,
      fill: colorExpressionSchema.optional(),
      line: shapeLineV2Schema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("set-shape-style"),
      ...elementOperationBase,
      style: shapeStyleSchema,
      expectedCurrentStyle: shapeStyleSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("add-element"),
      element: slideElementV2Schema,
      index: z.number().int().nonnegative().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("remove-element"),
      ...elementOperationBase,
      expectedElement: slideElementV2Schema.optional(),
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

export type SlideOperationIssueCode =
  | "operation.invalid"
  | "element.not-found"
  | "element.duplicate-id"
  | "animation.not-found"
  | "animation.duplicate-id"
  | "element.type-mismatch"
  | "slide.invalid-result"
  | "binding.read-only"
  | "schema.migration-required"
  | "project.resolution-invalid";

export interface SlideOperationIssue {
  readonly code: SlideOperationIssueCode;
  readonly message: string;
  readonly operationIndex?: number;
  readonly elementId?: string;
}

export class SlideOperationsError extends Error {
  constructor(public readonly issues: readonly SlideOperationIssue[]) {
    super(issues.map((issue) => issue.message).join("; "));
    this.name = "SlideOperationsError";
  }
}

export interface PreparedSlideOperations {
  readonly operations: SlideOperation[];
  readonly inverseOperations: SlideOperation[];
  readonly slide: SlideDocumentV2;
  readonly noOp: boolean;
}

export interface SlideOperationsPreflight {
  readonly applicable: boolean;
  readonly issues: readonly SlideOperationIssue[];
  readonly slide?: SlideDocumentV2;
  readonly inverseOperations?: readonly SlideOperation[];
  readonly noOp?: boolean;
}

export const slideOperationCapabilities = {
  schemaVersion: 1,
  maxBatchSize: 500,
  operationTypes: [
    "add-animation",
    "remove-animation",
    "set-animation-effect",
    "set-element-bounds",
    "set-text",
    "patch-text-style",
    "set-text-style",
    "patch-shape-style",
    "set-shape-style",
    "add-element",
    "remove-element",
    "reorder-element",
  ],
} as const;

function fail(
  code: SlideOperationIssueCode,
  message: string,
  operationIndex: number,
  elementId?: string,
): never {
  throw new SlideOperationsError([
    { code, message, operationIndex, ...(elementId ? { elementId } : {}) },
  ]);
}

function hasBinding(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasBinding);
  if (typeof value !== "object" || value === null) return false;
  if (
    Object.keys(value).length === 1 &&
    typeof (value as { variable?: unknown }).variable === "string"
  )
    return true;
  return Object.values(value).some(hasBinding);
}

function findElement(
  slide: SlideDocumentV2,
  id: string,
  operationIndex: number,
): { element: SlideElementV2; index: number } {
  const matches = slide.elements
    .map((element, index) => ({ element, index }))
    .filter(({ element }) => element.id === id);
  if (matches.length === 0)
    fail("element.not-found", `Element not found: ${id}`, operationIndex, id);
  if (matches.length > 1)
    fail(
      "element.duplicate-id",
      `Element id is ambiguous: ${id}`,
      operationIndex,
      id,
    );
  return matches[0]!;
}

function findAnimation(
  slide: SlideDocumentV2,
  id: string,
  operationIndex: number,
): {
  animation: NonNullable<SlideDocumentV2["animations"]>[number];
  index: number;
} {
  const matches = (slide.animations ?? [])
    .map((animation, index) => ({ animation, index }))
    .filter(({ animation }) => animation.id === id);
  if (matches.length === 0)
    fail("animation.not-found", `Animation not found: ${id}`, operationIndex);
  if (matches.length > 1)
    fail(
      "animation.duplicate-id",
      `Animation id is ambiguous: ${id}`,
      operationIndex,
    );
  return matches[0]!;
}

function exactEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function requireUnbound(
  value: unknown,
  operationIndex: number,
  elementId: string,
  field: string,
): void {
  if (hasBinding(value))
    fail(
      "binding.read-only",
      `Bound field is read-only: ${elementId}.${field}`,
      operationIndex,
      elementId,
    );
}

function assertBoundLeavesPreserved(
  current: unknown,
  candidate: unknown,
  operationIndex: number,
  elementId: string,
  field: string,
): void {
  if (!hasBinding(current)) return;
  if (
    typeof current === "object" &&
    current !== null &&
    Object.keys(current).length === 1 &&
    typeof (current as { variable?: unknown }).variable === "string"
  ) {
    if (!exactEqual(current, candidate))
      fail(
        "binding.read-only",
        `Bound field is read-only: ${elementId}.${field}`,
        operationIndex,
        elementId,
      );
    return;
  }
  if (Array.isArray(current)) {
    for (const [index, item] of current.entries())
      assertBoundLeavesPreserved(
        item,
        Array.isArray(candidate) ? candidate[index] : undefined,
        operationIndex,
        elementId,
        `${field}.${index}`,
      );
    return;
  }
  if (typeof current === "object" && current !== null) {
    const candidateRecord =
      typeof candidate === "object" && candidate !== null
        ? (candidate as Record<string, unknown>)
        : {};
    for (const [key, value] of Object.entries(
      current as Record<string, unknown>,
    ))
      assertBoundLeavesPreserved(
        value,
        candidateRecord[key],
        operationIndex,
        elementId,
        `${field}.${key}`,
      );
  }
}

function currentTextStyle(element: Extract<SlideElementV2, { type: "text" }>) {
  return element.style ? structuredClone(element.style) : null;
}

function currentShapeStyle(
  element: Extract<SlideElementV2, { type: "shape" }>,
) {
  return {
    ...(element.fill === undefined ? {} : { fill: element.fill }),
    ...(element.line === undefined
      ? {}
      : { line: structuredClone(element.line) }),
  };
}

function assertExpectedCurrent(
  actual: unknown,
  expected: unknown,
  operationIndex: number,
  elementId: string,
  field: string,
): void {
  if (!exactEqual(actual, expected))
    fail(
      "operation.invalid",
      `Current ${field} changed before inverse could be applied: ${elementId}`,
      operationIndex,
      elementId,
    );
}

function applyPreparedOperation(
  before: SlideDocumentV2,
  operation: SlideOperation,
  operationIndex: number,
): { slide: SlideDocumentV2; inverse: SlideOperation } {
  const next = structuredClone(before);
  if (operation.type === "add-animation") {
    if (
      (next.animations ?? []).some((item) => item.id === operation.animation.id)
    )
      fail(
        "animation.duplicate-id",
        `Duplicate animation id: ${operation.animation.id}`,
        operationIndex,
      );
    const animations = (next.animations ??= []);
    const index = Math.min(
      operation.index ?? animations.length,
      animations.length,
    );
    animations.splice(index, 0, structuredClone(operation.animation));
    return {
      slide: validateResult(next, operationIndex),
      inverse: {
        type: "remove-animation",
        animationId: operation.animation.id,
        expectedAnimation: structuredClone(operation.animation),
      },
    };
  }
  if (operation.type === "remove-animation") {
    const { animation, index } = findAnimation(
      next,
      operation.animationId,
      operationIndex,
    );
    if (operation.expectedAnimation !== undefined)
      assertExpectedCurrent(
        animation,
        operation.expectedAnimation,
        operationIndex,
        animation.id,
        "animation",
      );
    next.animations!.splice(index, 1);
    if (next.animations!.length === 0) delete next.animations;
    return {
      slide: validateResult(next, operationIndex),
      inverse: {
        type: "add-animation",
        animation: structuredClone(animation),
        index,
      },
    };
  }
  if (operation.type === "set-animation-effect") {
    const { animation } = findAnimation(
      next,
      operation.animationId,
      operationIndex,
    );
    if (operation.expectedEffect !== undefined)
      assertExpectedCurrent(
        animation.effect,
        operation.expectedEffect,
        operationIndex,
        animation.id,
        "animation effect",
      );
    const previousEffect = animation.effect;
    animation.effect = operation.effect;
    return {
      slide: validateResult(next, operationIndex),
      inverse: {
        type: "set-animation-effect",
        animationId: animation.id,
        effect: previousEffect,
        expectedEffect: operation.effect,
      },
    };
  }
  if (operation.type === "add-element") {
    if (next.elements.some((item) => item.id === operation.element.id))
      fail(
        "element.duplicate-id",
        `Duplicate element id: ${operation.element.id}`,
        operationIndex,
        operation.element.id,
      );
    requireUnbound(
      operation.element,
      operationIndex,
      operation.element.id,
      "element",
    );
    const index = Math.min(
      operation.index ?? next.elements.length,
      next.elements.length,
    );
    next.elements.splice(index, 0, operation.element);
    return {
      slide: validateResult(next, operationIndex),
      inverse: {
        type: "remove-element",
        elementId: operation.element.id,
        expectedElement: structuredClone(operation.element),
      },
    };
  }

  const { element, index } = findElement(
    next,
    operation.elementId,
    operationIndex,
  );
  if (operation.type === "remove-element") {
    if (operation.expectedElement !== undefined)
      assertExpectedCurrent(
        element,
        operation.expectedElement,
        operationIndex,
        element.id,
        "element",
      );
    requireUnbound(element, operationIndex, element.id, "element");
    next.elements.splice(index, 1);
    return {
      slide: validateResult(next, operationIndex),
      inverse: { type: "add-element", element, index },
    };
  }
  if (operation.type === "reorder-element") {
    next.elements.splice(index, 1);
    next.elements.splice(
      Math.min(operation.toIndex, next.elements.length),
      0,
      element,
    );
    return {
      slide: validateResult(next, operationIndex),
      inverse: {
        type: "reorder-element",
        elementId: element.id,
        toIndex: index,
      },
    };
  }
  if (operation.type === "set-element-bounds") {
    requireUnbound(
      { x: element.x, y: element.y, w: element.w, h: element.h },
      operationIndex,
      element.id,
      "bounds",
    );
    const inverse: SlideOperation = {
      type: "set-element-bounds",
      elementId: element.id,
      bounds: {
        x: element.x,
        y: element.y,
        w: element.w,
        h: element.h,
      } as Bounds,
    };
    Object.assign(element, operation.bounds);
    return { slide: validateResult(next, operationIndex), inverse };
  }
  if (operation.type === "set-text") {
    if (element.type !== "text")
      fail(
        "element.type-mismatch",
        "set-text requires a text element",
        operationIndex,
        element.id,
      );
    requireUnbound(element.text, operationIndex, element.id, "text");
    const inverse: SlideOperation = {
      type: "set-text",
      elementId: element.id,
      text: element.text as string,
    };
    element.text = operation.text;
    return { slide: validateResult(next, operationIndex), inverse };
  }
  if (
    operation.type === "patch-text-style" ||
    operation.type === "set-text-style"
  ) {
    if (element.type !== "text")
      fail(
        "element.type-mismatch",
        `${operation.type} requires a text element`,
        operationIndex,
        element.id,
      );
    if (operation.type === "patch-text-style") {
      for (const key of Object.keys(operation.style))
        requireUnbound(
          element.style?.[key as keyof typeof element.style],
          operationIndex,
          element.id,
          `style.${key}`,
        );
    } else if (operation.expectedCurrentStyle !== undefined) {
      assertExpectedCurrent(
        currentTextStyle(element),
        operation.expectedCurrentStyle,
        operationIndex,
        element.id,
        "style",
      );
      assertBoundLeavesPreserved(
        element.style,
        operation.style,
        operationIndex,
        element.id,
        "style",
      );
    } else {
      assertBoundLeavesPreserved(
        element.style,
        operation.style,
        operationIndex,
        element.id,
        "style",
      );
    }
    const previousStyle = currentTextStyle(element);
    if (operation.type === "patch-text-style")
      element.style = { ...element.style, ...operation.style };
    else if (operation.style === null) delete element.style;
    else element.style = structuredClone(operation.style);
    const inverse: SlideOperation = {
      type: "set-text-style",
      elementId: element.id,
      style: previousStyle,
      expectedCurrentStyle: currentTextStyle(element),
    };
    return { slide: validateResult(next, operationIndex), inverse };
  }
  if (element.type !== "shape")
    fail(
      "element.type-mismatch",
      `${operation.type} requires a shape element`,
      operationIndex,
      element.id,
    );
  if (operation.type === "patch-shape-style") {
    if (operation.fill !== undefined)
      requireUnbound(element.fill, operationIndex, element.id, "fill");
    if (operation.line !== undefined)
      for (const key of Object.keys(operation.line))
        requireUnbound(
          element.line?.[key as keyof typeof element.line],
          operationIndex,
          element.id,
          `line.${key}`,
        );
  } else if (operation.expectedCurrentStyle !== undefined) {
    assertExpectedCurrent(
      currentShapeStyle(element),
      operation.expectedCurrentStyle,
      operationIndex,
      element.id,
      "style",
    );
    assertBoundLeavesPreserved(
      { fill: element.fill, line: element.line },
      operation.style,
      operationIndex,
      element.id,
      "style",
    );
  } else {
    assertBoundLeavesPreserved(
      { fill: element.fill, line: element.line },
      operation.style,
      operationIndex,
      element.id,
      "style",
    );
  }
  const previousStyle = currentShapeStyle(element);
  if (operation.type === "patch-shape-style") {
    if (operation.fill !== undefined) element.fill = operation.fill;
    if (operation.line !== undefined)
      element.line = { ...element.line, ...operation.line };
  } else {
    if (operation.style.fill === undefined) delete element.fill;
    else element.fill = operation.style.fill;
    if (operation.style.line === undefined) delete element.line;
    else element.line = structuredClone(operation.style.line);
  }
  const inverse: SlideOperation = {
    type: "set-shape-style",
    elementId: element.id,
    style: previousStyle,
    expectedCurrentStyle: currentShapeStyle(element),
  };
  return { slide: validateResult(next, operationIndex), inverse };
}

function validateResult(
  value: unknown,
  operationIndex: number,
): SlideDocumentV2 {
  try {
    return slideV2Schema.parse(value);
  } catch (error) {
    fail(
      "slide.invalid-result",
      error instanceof Error ? error.message : String(error),
      operationIndex,
    );
  }
}

export function prepareSlideOperations(
  before: SlideDocumentV2,
  input: unknown,
): PreparedSlideOperations {
  let operations: SlideOperation[];
  try {
    operations = slideOperationsSchema.parse(input);
  } catch (error) {
    const message =
      error instanceof ZodError
        ? error.issues
            .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
            .join("; ")
        : error instanceof Error
          ? error.message
          : String(error);
    throw new SlideOperationsError([{ code: "operation.invalid", message }]);
  }
  const original = slideV2Schema.parse(before);
  let slide = original;
  const inverses: SlideOperation[] = [];
  for (const [index, operation] of operations.entries()) {
    const applied = applyPreparedOperation(slide, operation, index);
    slide = applied.slide;
    inverses.unshift(applied.inverse);
  }
  return {
    operations,
    inverseOperations: inverses,
    slide,
    noOp: exactEqual(original, slide),
  };
}

export function preflightSlideOperations(
  before: SlideDocumentV2,
  input: unknown,
): SlideOperationsPreflight {
  try {
    const prepared = prepareSlideOperations(before, input);
    return {
      applicable: true,
      issues: [],
      slide: prepared.slide,
      inverseOperations: prepared.inverseOperations,
      noOp: prepared.noOp,
    };
  } catch (error) {
    if (error instanceof SlideOperationsError)
      return { applicable: false, issues: error.issues };
    return {
      applicable: false,
      issues: [
        {
          code: "operation.invalid",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
}

export function applySlideOperation(
  slide: SlideDocumentV2,
  input: SlideOperation | unknown,
): SlideDocumentV2 {
  return prepareSlideOperations(slide, [input]).slide;
}

export function applySlideOperations(
  slide: SlideDocumentV2,
  input: SlideOperation[] | unknown,
): SlideDocumentV2 {
  return prepareSlideOperations(slide, input).slide;
}
