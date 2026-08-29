import { hexColorSchema } from "./schema-shared.js";

function channel(value: number): number {
  const normalized = value / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(color: string): number {
  const hex = hexColorSchema.parse(color);
  const red = channel(Number.parseInt(hex.slice(0, 2), 16));
  const green = channel(Number.parseInt(hex.slice(2, 4), 16));
  const blue = channel(Number.parseInt(hex.slice(4, 6), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(foreground: string, background: string): number {
  const fg = relativeLuminance(foreground);
  const bg = relativeLuminance(background);
  const lighter = Math.max(fg, bg);
  const darker = Math.min(fg, bg);
  return (lighter + 0.05) / (darker + 0.05);
}

export function minimumTextContrast(fontSize: number, bold: boolean): number {
  return fontSize >= 18 || (bold && fontSize >= 14) ? 3 : 4.5;
}
