import { describe, expect, it } from "vitest";
import {
  applySlideOperation,
  applySlideOperations,
  prepareSlideOperations,
  preflightSlideOperations,
  slideOperationSchema,
  type SlideOperation,
} from "./operations.js";
import type { SlideDocumentV2 } from "./schema-v2.js";

function baseSlide(): SlideDocumentV2 {
  return {
    schemaVersion: 2,
    id: "one",
    name: "One",
    elements: [
      {
        id: "title",
        type: "text",
        x: 1,
        y: 1,
        w: 4,
        h: 1,
        text: "Before",
      },
      {
        id: "box",
        type: "shape",
        shape: "rectangle",
        x: 1,
        y: 3,
        w: 2,
        h: 1,
      },
    ],
  };
}

it("applies typed edits without mutating source", () => {
  const slide = baseSlide();
  const next = applySlideOperation(slide, {
    type: "set-text",
    elementId: "title",
    text: "After",
  });
  expect(next.elements[0]).toMatchObject({ text: "After" });
  expect(slide.elements[0]).toMatchObject({ text: "Before" });
});

it("returns exact reverse-order inverses for multi-operation batches", () => {
  const before = baseSlide();
  const operations: SlideOperation[] = [
    { type: "set-text", elementId: "title", text: "After" },
    {
      type: "set-text-style",
      elementId: "title",
      style: { fontSize: 24, color: { role: "accent" } },
    },
    {
      type: "set-shape-style",
      elementId: "box",
      style: { fill: "112233", line: { width: 0 } },
    },
    { type: "reorder-element", elementId: "title", toIndex: 1 },
  ];
  const prepared = prepareSlideOperations(before, operations);
  expect(prepared.noOp).toBe(false);
  expect(
    applySlideOperations(prepared.slide, prepared.inverseOperations),
  ).toEqual(before);
});

it("edits one animation record without materializing bound timing", () => {
  const before: SlideDocumentV2 = {
    ...baseSlide(),
    animations: [
      {
        id: "title-enter",
        target: "title",
        cue: 0,
        effect: "fade-up",
        duration: { variable: "motionDuration" },
      },
      {
        id: "title-emphasis",
        target: "title",
        cue: 1,
        effect: "scale-in",
        delay: { variable: "motionDelay" },
      },
    ],
  };
  const prepared = prepareSlideOperations(before, [
    {
      type: "set-animation-effect",
      animationId: "title-enter",
      effect: "slide-left",
    },
  ]);
  expect(prepared.slide.animations).toEqual([
    {
      ...before.animations![0]!,
      effect: "slide-left",
    },
    before.animations![1],
  ]);
  expect(
    applySlideOperations(prepared.slide, prepared.inverseOperations),
  ).toEqual(before);
});

it("adds and removes animation records with exact ordering and inverses", () => {
  const before = baseSlide();
  const added = prepareSlideOperations(before, [
    {
      type: "add-animation",
      animation: {
        id: "title-enter",
        target: "title",
        cue: 0,
        effect: "fade-up",
      },
    },
  ]);
  expect(added.slide.animations).toHaveLength(1);
  expect(applySlideOperations(added.slide, added.inverseOperations)).toEqual(
    before,
  );
});

it("detects exact no-op batches", () => {
  const before = baseSlide();
  expect(
    prepareSlideOperations(before, [
      {
        type: "set-element-bounds",
        elementId: "title",
        bounds: { x: 1, y: 1, w: 4, h: 1 },
      },
    ]).noOp,
  ).toBe(true);
});

describe("operation runtime schema", () => {
  it.each([
    {
      type: "set-element-bounds",
      elementId: "title",
      bounds: { x: 1, y: 1, w: 2, h: 1, id: "hijack" },
    },
    { type: "unknown", elementId: "title" },
    { type: "reorder-element", elementId: "title", toIndex: -1 },
    {
      type: "patch-text-style",
      elementId: "title",
      style: { fontSize: 18, unsupported: true },
    },
    {
      type: "set-text",
      elementId: "title",
      text: "After",
      id: "mutated",
    },
  ])("rejects malformed operation %#", (operation) => {
    expect(() => slideOperationSchema.parse(operation)).toThrow();
  });

  it("validates array inputs before applying any operation", () => {
    const slide = baseSlide();
    expect(() =>
      applySlideOperations(slide, [
        { type: "set-text", elementId: "title", text: "After" },
        { type: "not-real" },
      ]),
    ).toThrow();
    expect(slide.elements[0]).toMatchObject({ text: "Before" });
  });
});

it("preflight reports structured issues without throwing", () => {
  const result = preflightSlideOperations(baseSlide(), [
    { type: "set-text", elementId: "missing", text: "After" },
  ]);
  expect(result).toMatchObject({
    applicable: false,
    issues: [{ code: "element.not-found", elementId: "missing" }],
  });
});

it("protects bound leaves from overwrites and destructive removal", () => {
  const slide = baseSlide();
  slide.elements[0] = {
    ...slide.elements[0]!,
    type: "text",
    text: { variable: "title" },
  };
  expect(
    preflightSlideOperations(slide, [
      { type: "set-text", elementId: "title", text: "After" },
    ]).issues[0]?.code,
  ).toBe("binding.read-only");
  expect(
    preflightSlideOperations(slide, [
      { type: "remove-element", elementId: "title" },
    ]).issues[0]?.code,
  ).toBe("binding.read-only");
});

it("generates executable inverses when unchanged text style siblings are bound", () => {
  const slide = baseSlide();
  slide.elements[0] = {
    id: "title",
    type: "text",
    x: 1,
    y: 1,
    w: 4,
    h: 1,
    text: "Before",
    style: { color: { variable: "brand" }, fontSize: 18 },
  };
  const prepared = prepareSlideOperations(slide, [
    {
      type: "patch-text-style",
      elementId: "title",
      style: { fontSize: 24 },
    },
  ]);
  expect(
    applySlideOperations(prepared.slide, prepared.inverseOperations),
  ).toEqual(slide);
  expect(
    preflightSlideOperations(slide, [
      {
        type: "set-text-style",
        elementId: "title",
        style: { fontSize: 24 },
      },
    ]).issues[0]?.code,
  ).toBe("binding.read-only");
});

it("generates executable inverses for bound shape siblings", () => {
  const slide = baseSlide();
  slide.elements[1] = {
    id: "box",
    type: "shape",
    shape: "rectangle",
    x: 1,
    y: 3,
    w: 2,
    h: 1,
    fill: { variable: "brand" },
    line: { color: { variable: "brand" }, width: 1 },
  };
  const preparedShape = prepareSlideOperations(slide, [
    {
      type: "patch-shape-style",
      elementId: "box",
      line: { width: 2 },
    },
  ]);
  expect(
    applySlideOperations(preparedShape.slide, preparedShape.inverseOperations),
  ).toEqual(slide);
});

it("does not let conditional inverse guards authorize bound leaf edits", () => {
  const slide = baseSlide();
  slide.elements[0] = {
    id: "title",
    type: "text",
    x: 1,
    y: 1,
    w: 4,
    h: 1,
    text: "Before",
    style: { color: { variable: "brand" }, fontSize: 18 },
  };
  slide.elements[1] = {
    id: "box",
    type: "shape",
    shape: "rectangle",
    x: 1,
    y: 3,
    w: 2,
    h: 1,
    fill: { variable: "brand" },
    line: { color: { variable: "brand" }, width: 1 },
  };

  expect(
    preflightSlideOperations(slide, [
      {
        type: "set-text-style",
        elementId: "title",
        expectedCurrentStyle: { color: { variable: "brand" }, fontSize: 18 },
        style: { fontSize: 24 },
      },
    ]).issues[0]?.code,
  ).toBe("binding.read-only");
  expect(
    preflightSlideOperations(slide, [
      {
        type: "set-shape-style",
        elementId: "box",
        expectedCurrentStyle: {
          fill: { variable: "brand" },
          line: { color: { variable: "brand" }, width: 1 },
        },
        style: { line: { width: 2 } },
      },
    ]).issues[0]?.code,
  ).toBe("binding.read-only");
  expect(
    preflightSlideOperations(slide, [
      {
        type: "remove-element",
        elementId: "title",
        expectedElement: slide.elements[0],
      },
    ]).issues[0]?.code,
  ).toBe("binding.read-only");
});

it("rejects new elements that introduce source bindings", () => {
  const slide = baseSlide();
  expect(
    preflightSlideOperations(slide, [
      {
        type: "add-element",
        element: {
          id: "newBound",
          type: "text",
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          text: { variable: "title" },
        },
      },
    ]).issues[0]?.code,
  ).toBe("binding.read-only");
});
