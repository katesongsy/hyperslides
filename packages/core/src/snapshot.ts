import type {
  DeckManifestV2,
  ResolvedDeckManifest,
  ResolvedSlideDocument,
  SlideDocumentV2,
} from "./schema-v2.js";

export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

export interface CanonicalProjectSlideEntry {
  readonly referenceId: string;
  readonly source: string;
  readonly slide: SlideDocumentV2;
  readonly revision: string;
}

export interface CanonicalProjectSnapshot {
  readonly root: string;
  readonly manifest: DeckManifestV2;
  readonly slides: readonly SlideDocumentV2[];
  readonly slideEntries: readonly CanonicalProjectSlideEntry[];
  readonly slideSources: Readonly<Record<string, string>>;
  readonly slideRevisions: Readonly<Record<string, string>>;
  readonly revision: string;
  readonly sourceVersions: {
    readonly manifest: 1 | 2;
    readonly slides: Readonly<Record<string, 1 | 2>>;
  };
}

export interface ResolvedProjectSlideEntry {
  readonly referenceId: string;
  readonly source: string;
  readonly slide: DeepReadonly<ResolvedSlideDocument>;
}

export interface ResolvedProjectSnapshot {
  readonly kind: "resolved-project";
  readonly root: string;
  readonly manifest: DeepReadonly<ResolvedDeckManifest>;
  readonly slides: readonly DeepReadonly<ResolvedSlideDocument>[];
  readonly slideEntries: readonly ResolvedProjectSlideEntry[];
  readonly slideSources: Readonly<Record<string, string>>;
  readonly sourceRevision: string;
  readonly resolutionRevision: string;
  readonly effectiveVariables: Readonly<
    Record<string, string | number | boolean>
  >;
}
