import { z } from "zod";

export const finiteNumberSchema = z.number().finite();
export const positiveNumberSchema = finiteNumberSchema.positive();

export const hexColorSchema = z
  .string()
  .regex(/^[0-9A-Fa-f]{6}$/, "Expected a six-digit hex color")
  .transform((value) => value.toUpperCase());

export const idSchema = z
  .string()
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/,
    "Use letters, numbers, underscores, or dashes",
  );

export function isSafeProjectRelativePath(value: string): boolean {
  return (
    value.length > 0 &&
    !value.startsWith("/") &&
    !value.startsWith("\\") &&
    !/^[A-Za-z]:/.test(value) &&
    !value.split(/[\\/]/).includes("..")
  );
}

export function isSupportedImagePath(value: string): boolean {
  return /\.(?:png|jpe?g|svg)$/i.test(value);
}

export function isSafeImageProjectRelativePath(value: string): boolean {
  return isSafeProjectRelativePath(value) && isSupportedImagePath(value);
}

export const safeProjectRelativePathSchema = z
  .string()
  .min(1)
  .refine(isSafeProjectRelativePath, "Path must be project-relative");

export const safeImageProjectRelativePathSchema = z
  .string()
  .min(1)
  .refine(isSafeProjectRelativePath, "Path must be project-relative")
  .refine(
    isSupportedImagePath,
    "Image path must end in .png, .jpg, .jpeg, or .svg",
  );

export const boundsSchema = z
  .object({
    x: finiteNumberSchema,
    y: finiteNumberSchema,
    w: positiveNumberSchema,
    h: positiveNumberSchema,
  })
  .strict();

export type Bounds = z.infer<typeof boundsSchema>;
