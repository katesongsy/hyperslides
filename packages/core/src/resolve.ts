import { ZodError } from "zod";
import {
  manifestUsesV2OnlyFeatures,
  SchemaMigrationRequiredError,
  slideUsesV2OnlyFeatures,
} from "./migration.js";
import {
  resolvedSlideV2Schema,
  variablesFileV2Schema,
  type DeckManifestV2,
  type ResolvedSlideDocument,
  type SlideDocumentV2,
  type VariableDefinition,
} from "./schema-v2.js";
import {
  hexColorSchema,
  safeImageProjectRelativePathSchema,
} from "./schema-shared.js";
import type {
  CanonicalProjectSnapshot,
  DeepReadonly,
  ResolvedProjectSnapshot,
} from "./snapshot.js";

export type VariableValue = string | number | boolean;
export type VariableOverrides = Readonly<Record<string, VariableValue>>;

type VariableType = VariableDefinition["type"];

export class ProjectResolutionError extends Error {
  readonly code = "project.resolution-invalid";
  constructor(
    public readonly context: string,
    message: string,
  ) {
    super(`Unable to resolve ${context}: ${message}`);
    this.name = "ProjectResolutionError";
  }
}

function parseDefinitionValue(
  definition: VariableDefinition,
  value: unknown,
  context: string,
): VariableValue {
  try {
    if (definition.type === "string") {
      if (typeof value !== "string") throw new Error("expected a string");
      return value;
    }
    if (definition.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value))
        throw new Error("expected a finite number");
      return value;
    }
    if (definition.type === "boolean") {
      if (typeof value !== "boolean") throw new Error("expected a boolean");
      return value;
    }
    if (definition.type === "color") return hexColorSchema.parse(value);
    return safeImageProjectRelativePathSchema.parse(value);
  } catch (error) {
    const message =
      error instanceof ZodError
        ? error.issues.map((issue) => issue.message).join("; ")
        : error instanceof Error
          ? error.message
          : String(error);
    throw new ProjectResolutionError(context, message);
  }
}

export function parseVariableOverrides(
  value: unknown,
  declarations: DeckManifestV2["variables"],
): VariableOverrides {
  let parsed: ReturnType<typeof variablesFileV2Schema.parse>;
  try {
    parsed = variablesFileV2Schema.parse(value);
  } catch (error) {
    throw new ProjectResolutionError(
      "variables file",
      error instanceof Error ? error.message : String(error),
    );
  }
  const overrides: Record<string, VariableValue> = {};
  for (const [name, input] of Object.entries(parsed.variables)) {
    const definition = declarations[name];
    if (!definition)
      throw new ProjectResolutionError(
        `variable ${name}`,
        "the variable is not declared by the manifest",
      );
    overrides[name] = parseDefinitionValue(
      definition,
      input,
      `variable ${name}`,
    );
  }
  return deepFreeze(overrides);
}

function isBinding(value: unknown): value is { variable: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === 1 &&
    typeof (value as { variable?: unknown }).variable === "string"
  );
}

function isRole(value: unknown): value is { role: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === 1 &&
    typeof (value as { role?: unknown }).role === "string"
  );
}

interface ResolutionContext {
  declarations: DeckManifestV2["variables"];
  values: Record<string, VariableValue>;
  theme: DeckManifestV2["theme"];
}

function resolveBinding(
  value: unknown,
  expected: VariableType,
  context: ResolutionContext,
  path: string,
): unknown {
  if (!isBinding(value)) return value;
  const definition = context.declarations[value.variable];
  if (!definition)
    throw new ProjectResolutionError(
      path,
      `unknown variable ${value.variable}`,
    );
  if (definition.type !== expected)
    throw new ProjectResolutionError(
      path,
      `variable ${value.variable} has type ${definition.type}, expected ${expected}`,
    );
  return context.values[value.variable];
}

function scalar<T>(
  value: unknown,
  expected: VariableType,
  context: ResolutionContext,
  path: string,
): T {
  return resolveBinding(value, expected, context, path) as T;
}

function color(
  value: unknown,
  context: ResolutionContext,
  path: string,
): string {
  if (isRole(value)) {
    const result =
      context.theme.colors[value.role as keyof typeof context.theme.colors];
    if (!result)
      throw new ProjectResolutionError(
        path,
        `unknown color role ${value.role}`,
      );
    return result;
  }
  return scalar<string>(value, "color", context, path);
}

function font(
  value: unknown,
  context: ResolutionContext,
  path: string,
): string {
  if (isRole(value)) {
    const result =
      context.theme.fonts[value.role as keyof typeof context.theme.fonts];
    if (!result)
      throw new ProjectResolutionError(path, `unknown font role ${value.role}`);
    return result;
  }
  return scalar<string>(value, "string", context, path);
}

function common(
  element: SlideDocumentV2["elements"][number],
  context: ResolutionContext,
  path: string,
) {
  return {
    id: element.id,
    x: scalar<number>(element.x, "number", context, `${path}.x`),
    y: scalar<number>(element.y, "number", context, `${path}.y`),
    w: scalar<number>(element.w, "number", context, `${path}.w`),
    h: scalar<number>(element.h, "number", context, `${path}.h`),
    rotation: scalar<number>(
      element.rotation ?? 0,
      "number",
      context,
      `${path}.rotation`,
    ),
    opacity: scalar<number>(
      element.opacity ?? 1,
      "number",
      context,
      `${path}.opacity`,
    ),
    locked: scalar<boolean>(
      element.locked ?? false,
      "boolean",
      context,
      `${path}.locked`,
    ),
    decorative: scalar<boolean>(
      element.decorative ?? false,
      "boolean",
      context,
      `${path}.decorative`,
    ),
    allowOverlap: scalar<boolean>(
      element.allowOverlap ?? false,
      "boolean",
      context,
      `${path}.allowOverlap`,
    ),
  };
}

function resolveSlide(
  slide: SlideDocumentV2,
  context: ResolutionContext,
): ResolvedSlideDocument {
  const elements = slide.elements.map((element, index) => {
    const path = `slide ${slide.id}.elements[${index}]`;
    const base = common(element, context, path);
    if (element.type === "text") {
      const style = element.style;
      return {
        ...base,
        type: "text" as const,
        text: scalar<string>(element.text, "string", context, `${path}.text`),
        style: {
          fontFamily: font(
            style?.fontFamily ?? context.theme.fonts.body,
            context,
            `${path}.style.fontFamily`,
          ),
          fontSize: scalar<number>(
            style?.fontSize ?? 18,
            "number",
            context,
            `${path}.style.fontSize`,
          ),
          color: color(
            style?.color ?? context.theme.colors.text,
            context,
            `${path}.style.color`,
          ),
          bold: scalar<boolean>(
            style?.bold ?? false,
            "boolean",
            context,
            `${path}.style.bold`,
          ),
          italic: scalar<boolean>(
            style?.italic ?? false,
            "boolean",
            context,
            `${path}.style.italic`,
          ),
          align: style?.align ?? "left",
          verticalAlign: style?.verticalAlign ?? "top",
          margin: scalar<number>(
            style?.margin ?? 0,
            "number",
            context,
            `${path}.style.margin`,
          ),
        },
      };
    }
    if (element.type === "shape") {
      return {
        ...base,
        type: "shape" as const,
        shape: element.shape,
        fill:
          element.shape === "line"
            ? undefined
            : color(
                element.fill ?? context.theme.colors.accent,
                context,
                `${path}.fill`,
              ),
        line: {
          color: color(
            element.line?.color ?? context.theme.colors.text,
            context,
            `${path}.line.color`,
          ),
          width: scalar<number>(
            element.line?.width ?? 1,
            "number",
            context,
            `${path}.line.width`,
          ),
        },
      };
    }
    return {
      ...base,
      type: "image" as const,
      src: scalar<string>(element.src, "asset", context, `${path}.src`),
      fit: element.fit,
      ...(element.alt === undefined
        ? {}
        : {
            alt: scalar<string>(element.alt, "string", context, `${path}.alt`),
          }),
    };
  });
  const animations = (slide.animations ?? []).map((animation, index) => {
    const path = `slide ${slide.id}.animations[${index}]`;
    return {
      id: animation.id,
      target: animation.target,
      cue: animation.cue,
      effect: animation.effect,
      duration: scalar<number>(
        animation.duration ?? 0.6,
        "number",
        context,
        `${path}.duration`,
      ),
      delay: scalar<number>(
        animation.delay ?? 0,
        "number",
        context,
        `${path}.delay`,
      ),
      ease: animation.ease ?? "power2.out",
    };
  });
  try {
    return resolvedSlideV2Schema.parse({
      schemaVersion: 2,
      id: slide.id,
      name: slide.name,
      background: {
        color: color(
          slide.background?.color ?? context.theme.colors.background,
          context,
          `slide ${slide.id}.background.color`,
        ),
      },
      elements,
      animations,
    });
  } catch (error) {
    throw new ProjectResolutionError(
      `slide ${slide.id}`,
      error instanceof Error ? error.message : String(error),
    );
  }
}

export function deepFreeze<T>(value: T): DeepReadonly<T> {
  if (typeof value !== "object" || value === null || Object.isFrozen(value))
    return value as DeepReadonly<T>;
  for (const nested of Object.values(value as Record<string, unknown>))
    deepFreeze(nested);
  return Object.freeze(value) as DeepReadonly<T>;
}

function stableVariables(values: Record<string, VariableValue>): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.keys(values)
        .sort()
        .map((key) => [key, values[key]]),
    ),
  );
}

function smallHash(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < value.length; index++) {
    hash ^= BigInt(value.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

export function resolveProject(
  source: CanonicalProjectSnapshot,
  overrides?: VariableOverrides,
  options?: { requestedFeature?: "variables-file" },
): ResolvedProjectSnapshot {
  const fullyV2 =
    source.sourceVersions.manifest === 2 &&
    Object.values(source.sourceVersions.slides).every(
      (version) => version === 2,
    );
  const usesV2Features =
    manifestUsesV2OnlyFeatures(source.manifest) ||
    source.slides.some(slideUsesV2OnlyFeatures);
  if (
    !fullyV2 &&
    (usesV2Features || overrides !== undefined || options?.requestedFeature)
  )
    throw new SchemaMigrationRequiredError();

  const effective: Record<string, VariableValue> = {};
  for (const [name, definition] of Object.entries(source.manifest.variables))
    effective[name] = parseDefinitionValue(
      definition,
      overrides?.[name] ?? definition.default,
      `variable ${name}`,
    );
  for (const name of Object.keys(overrides ?? {}))
    if (!source.manifest.variables[name])
      throw new ProjectResolutionError(
        `variable ${name}`,
        "the variable is not declared by the manifest",
      );

  const context: ResolutionContext = {
    declarations: source.manifest.variables,
    values: effective,
    theme: source.manifest.theme,
  };
  const slides = source.slides.map((slide) => resolveSlide(slide, context));
  const slideEntries = source.slideEntries.map((entry, index) => ({
    referenceId: entry.referenceId,
    source: entry.source,
    slide: slides[index]!,
  }));
  const result = {
    kind: "resolved-project" as const,
    root: source.root,
    manifest: structuredClone(source.manifest),
    slides,
    slideEntries,
    slideSources: { ...source.slideSources },
    sourceRevision: source.revision,
    resolutionRevision: smallHash(
      `${source.revision}\0${stableVariables(effective)}`,
    ),
    effectiveVariables: { ...effective },
  };
  return deepFreeze(result) as ResolvedProjectSnapshot;
}
