import { describe, expect, it } from "vitest";
import {
  applySlideOperation,
  applySlideOperations,
  slideOperationSchema,
} from "./operations.js";

it("applies typed edits without mutating source", () => {
  const slide = {
    schemaVersion: 1 as const,
    id: "one",
    name: "One",
    elements: [
      {
        id: "title",
        type: "text" as const,
        x: 1,
        y: 1,
        w: 4,
        h: 1,
        text: "Before",
      },
    ],
  };
  const next = applySlideOperation(slide, {
    type: "set-text",
    elementId: "title",
    text: "After",
  });
  expect((next.elements[0] as { text: string }).text).toBe("After");
  expect(slide.elements[0]!.text).toBe("Before");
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
    const slide = {
      schemaVersion: 1 as const,
      id: "one",
      name: "One",
      elements: [
        {
          id: "title",
          type: "text" as const,
          x: 1,
          y: 1,
          w: 4,
          h: 1,
          text: "Before",
        },
      ],
    };
    expect(() =>
      applySlideOperations(slide, [
        { type: "set-text", elementId: "title", text: "After" },
        { type: "not-real" },
      ]),
    ).toThrow();
    expect(slide.elements[0]!.text).toBe("Before");
  });
});
