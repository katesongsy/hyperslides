import { describe, expect, it } from "vitest";
import { slideSchema } from "./schema.js";

const base = {
  schemaVersion: 1 as const,
  id: "slide-1",
  name: "Slide",
  elements: [],
};

describe("slide schema", () => {
  it("normalizes colors", () => {
    const slide = slideSchema.parse({
      ...base,
      background: { color: "aabbcc" },
    });
    expect(slide.background?.color).toBe("AABBCC");
  });

  it("rejects unknown element types and unsafe assets", () => {
    expect(() =>
      slideSchema.parse({
        ...base,
        elements: [{ id: "x", type: "video", x: 0, y: 0, w: 1, h: 1 }],
      }),
    ).toThrow();
    expect(() =>
      slideSchema.parse({
        ...base,
        elements: [
          {
            id: "x",
            type: "image",
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            src: "../secret.png",
          },
        ],
      }),
    ).toThrow();
  });
});
