export function parseNumericDraft(
  draft: string,
  options: { positive?: boolean } = {},
): number | undefined {
  if (draft.trim() === "") return undefined;
  const value = Number(draft);
  if (!Number.isFinite(value)) return undefined;
  if (options.positive && value <= 0) return undefined;
  return value;
}
