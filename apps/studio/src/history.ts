import type { SlideOperation } from "@hyperslides/core";

export const HISTORY_LIMIT = 100;
export const COALESCE_WINDOW_MS = 500;

export interface HistoryEntry {
  slideId: string;
  label: string;
  forward: SlideOperation[];
  inverse: SlideOperation[];
  coalesce?: { key: string; at: number };
}

export interface HistoryState {
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}

export const emptyHistory = (): HistoryState => ({ undo: [], redo: [] });

function operationTarget(operation: SlideOperation): string | undefined {
  if (
    operation.type === "add-animation" ||
    operation.type === "remove-animation" ||
    operation.type === "set-animation-effect" ||
    operation.type === "add-element" ||
    operation.type === "remove-element" ||
    operation.type === "reorder-element" ||
    operation.type === "set-text-style" ||
    operation.type === "set-shape-style"
  )
    return undefined;
  return operation.elementId;
}

function patchFieldSet(operation: SlideOperation): string {
  if (operation.type === "patch-text-style")
    return Object.keys(operation.style).sort().join(",");
  if (operation.type === "patch-shape-style") {
    const fields: string[] = [];
    if (operation.fill !== undefined) fields.push("fill");
    if (operation.line !== undefined)
      for (const key of Object.keys(operation.line).sort())
        fields.push(`line.${key}`);
    return fields.join(",");
  }
  return "";
}

function canCoalesce(left: HistoryEntry, right: HistoryEntry): boolean {
  if (!left.coalesce || !right.coalesce) return false;
  if (left.slideId !== right.slideId) return false;
  if (left.coalesce.key !== right.coalesce.key) return false;
  if (right.coalesce.at - left.coalesce.at > COALESCE_WINDOW_MS) return false;
  if (left.forward.length !== 1 || right.forward.length !== 1) return false;
  const a = left.forward[0]!;
  const b = right.forward[0]!;
  if (a.type !== b.type) return false;
  if (
    ![
      "set-element-bounds",
      "set-text",
      "patch-text-style",
      "patch-shape-style",
    ].includes(a.type)
  )
    return false;
  if (operationTarget(a) !== operationTarget(b)) return false;
  return patchFieldSet(a) === patchFieldSet(b);
}

export function recordHistory(
  state: HistoryState,
  entry: HistoryEntry,
): HistoryState {
  const undo = [...state.undo];
  const previous = undo.at(-1);
  if (previous && canCoalesce(previous, entry)) {
    undo[undo.length - 1] = {
      ...entry,
      inverse: previous.inverse,
      coalesce: entry.coalesce,
    };
  } else {
    undo.push(entry);
    if (undo.length > HISTORY_LIMIT)
      undo.splice(0, undo.length - HISTORY_LIMIT);
  }
  return { undo, redo: [] };
}

export function popUndo(state: HistoryState): {
  state: HistoryState;
  entry?: HistoryEntry;
} {
  const undo = [...state.undo];
  const entry = undo.pop();
  return {
    state: { undo, redo: entry ? [...state.redo, entry] : state.redo },
    entry,
  };
}

export function popRedo(state: HistoryState): {
  state: HistoryState;
  entry?: HistoryEntry;
} {
  const redo = [...state.redo];
  const entry = redo.pop();
  return {
    state: { undo: entry ? [...state.undo, entry] : state.undo, redo },
    entry,
  };
}

export async function topEntryAfterPendingSaves(options: {
  stack: "undo" | "redo";
  waitForPendingSaves(): Promise<unknown>;
  getHistory(): HistoryState;
  getSlideId(): string | undefined;
}): Promise<HistoryEntry | undefined> {
  await options.waitForPendingSaves();
  const entry = options.getHistory()[options.stack].at(-1);
  return entry && options.getSlideId() === entry.slideId ? entry : undefined;
}
