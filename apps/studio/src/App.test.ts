import { describe, expect, it } from "vitest";
import type { ResolvedSlideDocument } from "@hyperslides/core";
import {
  animationEffectOperation,
  boundElementField,
  elementHasBoundGeometry,
} from "./App.js";

const slide: ResolvedSlideDocument = {
  schemaVersion: 2,
  id: "one",
  name: "One",
  background: { color: "FFFFFF" },
  animations: [
    {
      id: "title-enter",
      target: "title",
      cue: 0,
      effect: "fade-up",
      duration: 0.6,
      delay: 0.1,
      ease: "power2.out",
    },
    {
      id: "title-emphasis",
      target: "title",
      cue: 1,
      effect: "scale-in",
      duration: 0.4,
      delay: 0,
      ease: "power1.out",
    },
  ],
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

describe("Studio animation operations", () => {
  it("edits or removes only the first matching record", () => {
    expect(animationEffectOperation(slide, "title", "slide-left")).toEqual({
      type: "set-animation-effect",
      animationId: "title-enter",
      effect: "slide-left",
    });
    expect(animationEffectOperation(slide, "title", "none")).toEqual({
      type: "remove-animation",
      animationId: "title-enter",
    });
  });
});

describe("Studio binding guards", () => {
  it("treats any bound geometry leaf as disabling the full bounds operation", () => {
    const paths = ["elements[0].w"];

    expect(boundElementField(slide, paths, "title", "x")).toBe(false);
    expect(elementHasBoundGeometry(slide, paths, "title")).toBe(true);
  });
});
