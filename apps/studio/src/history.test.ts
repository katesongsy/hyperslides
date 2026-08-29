import { describe, expect, it } from "vitest";
import type { SlideOperation } from "@hyperslides/core";
import {
  HISTORY_LIMIT,
  emptyHistory,
  popRedo,
  popUndo,
  recordHistory,
  topEntryAfterPendingSaves,
  type HistoryEntry,
} from "./history.js";

const bounds = (x: number): SlideOperation => ({
  type: "set-element-bounds",
  elementId: "a",
  bounds: { x, y: 1, w: 2, h: 3 },
});

const entry = (
  forward: SlideOperation,
  at = 0,
  key = "bounds:a",
  slideId = "one",
): HistoryEntry => ({
  slideId,
  label: "Edit",
  forward: [forward],
  inverse: [bounds(-1)],
  coalesce: { key, at },
});

describe("Studio history", () => {
  it("clears redo on new history and moves entries only through pop helpers", () => {
    const first = entry(bounds(1));
    const second = entry(
      { type: "set-text", elementId: "a", text: "A" },
      10,
      "text:a",
    );
    const withUndo = recordHistory(emptyHistory(), first);
    const popped = popUndo(withUndo);
    expect(popped.entry).toBe(first);
    expect(popped.state.redo).toEqual([first]);
    expect(recordHistory(popped.state, second).redo).toEqual([]);
    expect(popRedo(popped.state).entry).toBe(first);
  });

  it("coalesces adjacent matching edits while preserving earliest inverse and latest forward", () => {
    const first = entry(bounds(1), 100);
    const second = { ...entry(bounds(2), 600), inverse: [bounds(1)] };
    const state = recordHistory(recordHistory(emptyHistory(), first), second);
    expect(state.undo).toHaveLength(1);
    expect(state.undo[0]!.forward).toEqual([bounds(2)]);
    expect(state.undo[0]!.inverse).toEqual(first.inverse);
  });

  it("does not coalesce structural edits, different slides, or different patch fields", () => {
    const structural = entry({
      type: "reorder-element",
      elementId: "a",
      toIndex: 0,
    });
    expect(
      recordHistory(recordHistory(emptyHistory(), structural), structural).undo,
    ).toHaveLength(2);

    const one = entry({
      type: "patch-text-style",
      elementId: "a",
      style: { color: "111111" },
    });
    const two = entry(
      { type: "patch-text-style", elementId: "a", style: { bold: true } },
      10,
    );
    expect(
      recordHistory(recordHistory(emptyHistory(), one), two).undo,
    ).toHaveLength(2);

    expect(
      recordHistory(
        recordHistory(emptyHistory(), entry(bounds(1), 0)),
        entry(bounds(2), 10, "bounds:a", "two"),
      ).undo,
    ).toHaveLength(2);
  });

  it("keeps only the bounded current-slide stack", () => {
    let state = emptyHistory();
    for (let index = 0; index < HISTORY_LIMIT + 5; index++)
      state = recordHistory(
        state,
        entry(bounds(index), index, `bounds:a:${index}`),
      );
    expect(state.undo).toHaveLength(HISTORY_LIMIT);
    expect(
      (
        state.undo[0]!.forward[0] as Extract<
          SlideOperation,
          { type: "set-element-bounds" }
        >
      ).bounds.x,
    ).toBe(5);
  });

  it("re-reads the top command after pending save interleaving", async () => {
    const first = entry(bounds(1), 0, "bounds:a:first");
    const second = entry(bounds(2), 0, "bounds:a:second");
    let state = recordHistory(emptyHistory(), first);
    const pending = Promise.resolve().then(() => {
      state = recordHistory(state, second);
    });

    await expect(
      topEntryAfterPendingSaves({
        stack: "undo",
        waitForPendingSaves: () => pending,
        getHistory: () => state,
        getSlideId: () => "one",
      }),
    ).resolves.toBe(second);
  });
});
