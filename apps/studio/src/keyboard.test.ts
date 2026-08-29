import { describe, expect, it } from "vitest";
import { isEditableTarget, shortcutFromKeyboardEvent } from "./keyboard.js";

describe("keyboard shortcuts", () => {
  it("recognizes platform undo and redo shortcuts", () => {
    expect(shortcutFromKeyboardEvent({ key: "z", metaKey: true })).toBe("undo");
    expect(shortcutFromKeyboardEvent({ key: "Z", ctrlKey: true })).toBe("undo");
    expect(
      shortcutFromKeyboardEvent({ key: "z", ctrlKey: true, shiftKey: true }),
    ).toBe("redo");
    expect(shortcutFromKeyboardEvent({ key: "y", ctrlKey: true })).toBe("redo");
  });

  it("ignores editable, repeated, composing, alt, and already-prevented events", () => {
    expect(
      shortcutFromKeyboardEvent({
        key: "z",
        ctrlKey: true,
        target: { tagName: "input" },
      }),
    ).toBeUndefined();
    expect(
      shortcutFromKeyboardEvent({ key: "z", ctrlKey: true, repeat: true }),
    ).toBeUndefined();
    expect(
      shortcutFromKeyboardEvent({ key: "z", ctrlKey: true, isComposing: true }),
    ).toBeUndefined();
    expect(
      shortcutFromKeyboardEvent({ key: "z", ctrlKey: true, altKey: true }),
    ).toBeUndefined();
    expect(
      shortcutFromKeyboardEvent({
        key: "z",
        ctrlKey: true,
        defaultPrevented: true,
      }),
    ).toBeUndefined();
  });

  it("detects native editable targets by tag or contenteditable ancestor", () => {
    expect(isEditableTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isEditableTarget({ tagName: "select" })).toBe(true);
    expect(isEditableTarget({ isContentEditable: true })).toBe(true);
    expect(isEditableTarget({ closest: () => ({}) })).toBe(true);
    expect(isEditableTarget({ tagName: "button" })).toBe(false);
  });
});
