import { describe, expect, it } from "vitest";
import { parseNumericDraft } from "./inspectorDrafts.js";

describe("parseNumericDraft", () => {
  it("allows finite coordinates, including zero and negatives", () => {
    expect(parseNumericDraft("0")).toBe(0);
    expect(parseNumericDraft("-1.25")).toBe(-1.25);
  });

  it("rejects temporary blanks and non-finite values", () => {
    expect(parseNumericDraft("")).toBeUndefined();
    expect(parseNumericDraft("   ")).toBeUndefined();
    expect(parseNumericDraft("Infinity")).toBeUndefined();
    expect(parseNumericDraft("not-a-number")).toBeUndefined();
  });

  it("requires positive sizes when requested", () => {
    expect(parseNumericDraft("12", { positive: true })).toBe(12);
    expect(parseNumericDraft("0", { positive: true })).toBeUndefined();
    expect(parseNumericDraft("-2", { positive: true })).toBeUndefined();
  });
});
