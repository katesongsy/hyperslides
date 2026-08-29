import { describe, expect, it } from "vitest";
import type { ResolvedSlideDocument } from "@hyperslides/core";
import { boundElementField, elementHasBoundGeometry } from "./App.js";

const slide: ResolvedSlideDocument = {
  schemaVersion: 2,
  id: "one",
  name: "One",
  background: { color: "FFFFFF" },
  elements: [
    {
      id: "title",
      type: "text",
      x: 1,
      y: 1,
      w: 4,
      h: 1,
      rotation: 0,
      opacity: 1,
      locked: false,
      decorative: false,
      allowOverlap: false,
      text: "Title",
      style: {
        fontFamily: "Aptos",
        fontSize: 24,
        color: "111111",
        bold: false,
        italic: false,
        align: "left",
        verticalAlign: "top",
        margin: 0,
      },
    },
  ],
};

describe("Studio binding guards", () => {
  it("treats any bound geometry leaf as disabling the full bounds operation", () => {
    const paths = ["elements[0].w"];

    expect(boundElementField(slide, paths, "title", "x")).toBe(false);
    expect(elementHasBoundGeometry(slide, paths, "title")).toBe(true);
  });
});
