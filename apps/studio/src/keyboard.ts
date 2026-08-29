export type StudioShortcut = "undo" | "redo";

export interface KeyboardEventLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  target?: unknown;
}

function tagName(target: unknown): string | undefined {
  const tag = (target as { tagName?: unknown })?.tagName;
  return typeof tag === "string" ? tag.toLowerCase() : undefined;
}

export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const tag = tagName(target);
  if (tag && ["input", "textarea", "select"].includes(tag)) return true;
  if ((target as { isContentEditable?: unknown }).isContentEditable === true)
    return true;
  const closest = (target as { closest?: unknown }).closest;
  if (typeof closest === "function") {
    try {
      return Boolean(closest.call(target, "[contenteditable=true]"));
    } catch {
      return false;
    }
  }
  return false;
}

export function shortcutFromKeyboardEvent(
  event: KeyboardEventLike,
): StudioShortcut | undefined {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.altKey ||
    isEditableTarget(event.target)
  )
    return undefined;
  const key = event.key.toLowerCase();
  const primary = Boolean(event.metaKey || event.ctrlKey);
  if (!primary) return undefined;
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && event.ctrlKey && !event.metaKey && !event.shiftKey)
    return "redo";
  return undefined;
}
