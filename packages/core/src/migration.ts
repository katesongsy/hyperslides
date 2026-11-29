import {
  deckManifestV1Schema,
  slideV1Schema,
  type DeckManifestV1,
  type SlideDocumentV1,
} from "./schema-v1.js";
import {
  deckManifestV2Schema,
  slideV2Schema,
  type DeckManifestV2,
  type SlideDocumentV2,
} from "./schema-v2.js";

export interface MigrationResult<T> {
  readonly document: T;
  readonly sourceVersion: 1 | 2;
  readonly migrated: boolean;
}

export class SchemaVersionError extends Error {
  readonly code = "schema.version-invalid";
  constructor(
    public readonly kind: "manifest" | "slide",
    public readonly version: unknown,
  ) {
    super(
      `${kind} schemaVersion must be an own positive integer supported by HyperSlides (1 or 2); received ${String(version)}`,
    );
    this.name = "SchemaVersionError";
  }
}

export class SchemaMigrationRequiredError extends Error {
  readonly code = "schema.migration-required";
  readonly hint = "Run hyperslides migrate <directory>.";
  constructor(message = "This change requires a fully schema v2 project.") {
    super(`${message} ${"Run hyperslides migrate <directory>."}`);
    this.name = "SchemaMigrationRequiredError";
  }
}

function ownVersion(value: unknown, kind: "manifest" | "slide"): 1 | 2 {
  if (
    typeof value !== "object" ||
    value === null ||
    !Object.prototype.hasOwnProperty.call(value, "schemaVersion")
  )
    throw new SchemaVersionError(kind, undefined);
  const version = (value as { schemaVersion?: unknown }).schemaVersion;
  if (!Number.isInteger(version) || (version !== 1 && version !== 2))
    throw new SchemaVersionError(kind, version);
  return version;
}

export function migrateManifestV1ToV2(value: DeckManifestV1): DeckManifestV2 {
  const source = deckManifestV1Schema.parse(value);
  return deckManifestV2Schema.parse({
    ...structuredClone(source),
    schemaVersion: 2,
    theme: {
      fonts: { ...source.theme.fonts },
      colors: {
        ...source.theme.colors,
        surface: source.theme.colors.background,
        mutedText: source.theme.colors.text,
      },
    },
    variables: {},
  });
}

export function migrateSlideV1ToV2(value: SlideDocumentV1): SlideDocumentV2 {
  const source = slideV1Schema.parse(value);
  return slideV2Schema.parse({ ...structuredClone(source), schemaVersion: 2 });
}

export function readManifest(value: unknown): MigrationResult<DeckManifestV2> {
  const version = ownVersion(value, "manifest");
  if (version === 2)
    return {
      document: deckManifestV2Schema.parse(value),
      sourceVersion: 2,
      migrated: false,
    };
  return {
    document: migrateManifestV1ToV2(deckManifestV1Schema.parse(value)),
    sourceVersion: 1,
    migrated: true,
  };
}

export function readSlide(value: unknown): MigrationResult<SlideDocumentV2> {
  const version = ownVersion(value, "slide");
  if (version === 2)
    return {
      document: slideV2Schema.parse(value),
      sourceVersion: 2,
      migrated: false,
    };
  return {
    document: migrateSlideV1ToV2(slideV1Schema.parse(value)),
    sourceVersion: 1,
    migrated: true,
  };
}

function containsExpression(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsExpression);
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (
    Object.prototype.hasOwnProperty.call(record, "role") ||
    Object.prototype.hasOwnProperty.call(record, "variable")
  )
    return true;
  return Object.values(record).some(containsExpression);
}

export function slideUsesV2OnlyFeatures(slide: SlideDocumentV2): boolean {
  return (slide.animations?.length ?? 0) > 0 || containsExpression(slide);
}

export function manifestUsesV2OnlyFeatures(manifest: DeckManifestV2): boolean {
  return Object.keys(manifest.variables).length > 0;
}

export function slideV2ToV1(value: SlideDocumentV2): SlideDocumentV1 {
  const source = slideV2Schema.parse(value);
  if (slideUsesV2OnlyFeatures(source))
    throw new SchemaMigrationRequiredError(
      "Animations, bindings, and theme role expressions cannot be written to a v1 slide.",
    );
  const { animations: _animations, ...compatible } = structuredClone(source);
  return slideV1Schema.parse({ ...compatible, schemaVersion: 1 });
}

export function manifestV2ToV1(value: DeckManifestV2): DeckManifestV1 {
  const source = deckManifestV2Schema.parse(value);
  if (manifestUsesV2OnlyFeatures(source))
    throw new SchemaMigrationRequiredError(
      "Variable declarations cannot be written to a v1 manifest.",
    );
  return deckManifestV1Schema.parse({
    ...structuredClone(source),
    schemaVersion: 1,
    theme: {
      fonts: { ...source.theme.fonts },
      colors: {
        background: source.theme.colors.background,
        text: source.theme.colors.text,
        accent: source.theme.colors.accent,
      },
    },
    variables: undefined,
  });
}
