import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { ZodError } from "zod";
import { assertProjectIdentity, ProjectIdentityError } from "./identity.js";
import {
  readManifest,
  readSlide,
  slideV2ToV1,
  type MigrationResult,
} from "./migration.js";
import {
  prepareSlideOperations,
  preflightSlideOperations,
  slideOperationCapabilities,
  slideOperationsSchema,
  type SlideOperation,
  type SlideOperationsPreflight,
} from "./operations.js";
import {
  slideV2Schema,
  type DeckManifestV2,
  type SlideDocumentV2,
} from "./schema-v2.js";
import type {
  CanonicalProjectSnapshot,
  CanonicalProjectSlideEntry,
} from "./snapshot.js";
import {
  parseVariableOverrides,
  resolveProject,
  type VariableOverrides,
} from "./resolve.js";

export {
  assertProjectIdentity,
  projectIdentityIssues,
  ProjectIdentityError,
} from "./identity.js";
export type ProjectSnapshot = CanonicalProjectSnapshot;
export type ProjectSlideEntry = CanonicalProjectSlideEntry;

export class ProjectValidationError extends Error {
  constructor(
    public readonly source: string,
    public readonly issues: string[],
  ) {
    super(`Invalid HyperSlides source ${source}: ${issues.join("; ")}`);
    this.name = "ProjectValidationError";
  }
}

export class RevisionConflictError extends Error {
  constructor(
    public readonly expected: string,
    public readonly actual: string,
  ) {
    super("The slide changed on disk. Reload before saving.");
    this.name = "RevisionConflictError";
  }
}

export class ProjectMigrationRollbackError extends Error {
  constructor(
    public readonly originalError: unknown,
    public readonly rollbackErrors: readonly unknown[],
    public readonly journalPath: string,
  ) {
    super(
      `Project migration failed and rollback was incomplete. Journal retained at ${journalPath}.`,
    );
    this.name = "ProjectMigrationRollbackError";
  }
}

export function contentRevision(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex")
    .slice(0, 16);
}

function documentRevision(sourceVersion: 1 | 2, value: unknown): string {
  return contentRevision({ sourceVersion, document: value });
}

function escapes(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel.startsWith(".." + sep) || rel === ".." || isAbsolute(rel);
}

export function resolveInside(
  root: string,
  projectRelativePath: string,
): string {
  if (
    !projectRelativePath ||
    isAbsolute(projectRelativePath) ||
    projectRelativePath.split(/[\\/]/).includes("..")
  )
    throw new Error(`Unsafe project path: ${projectRelativePath}`);
  const absoluteRoot = resolve(root);
  const target = resolve(absoluteRoot, projectRelativePath);
  if (escapes(absoluteRoot, target))
    throw new Error(`Path escapes project: ${projectRelativePath}`);
  return target;
}

export async function resolveExistingInside(
  root: string,
  projectRelativePath: string,
): Promise<string> {
  const target = resolveInside(root, projectRelativePath);
  const [realRoot, realTarget] = await Promise.all([
    realpath(resolve(root)),
    realpath(target),
  ]);
  if (escapes(realRoot, realTarget))
    throw new Error(`Symlink escapes project: ${projectRelativePath}`);
  return realTarget;
}

async function parseJsonFile(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw new ProjectValidationError(file, [
      error instanceof Error ? error.message : String(error),
    ]);
  }
}

function validationIssues(error: unknown): string[] {
  return error instanceof ZodError
    ? error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    : [error instanceof Error ? error.message : String(error)];
}

async function readCompatible<T>(
  file: string,
  reader: (value: unknown) => MigrationResult<T>,
): Promise<MigrationResult<T>> {
  const value = await parseJsonFile(file);
  try {
    return reader(value);
  } catch (error) {
    throw new ProjectValidationError(file, validationIssues(error));
  }
}

export async function loadProject(
  root: string,
): Promise<CanonicalProjectSnapshot> {
  const absoluteRoot = resolve(root);
  const manifestResult = await readCompatible(
    await resolveExistingInside(absoluteRoot, "hyperslides.json"),
    readManifest,
  );
  const manifest = manifestResult.document;
  const slides: SlideDocumentV2[] = [];
  const slideEntries: CanonicalProjectSlideEntry[] = [];
  const slideSources: Record<string, string> = {};
  const slideRevisions: Record<string, string> = {};
  const slideSourceVersions: Record<string, 1 | 2> = {};
  for (const ref of manifest.slides) {
    const result = await readCompatible(
      await resolveExistingInside(absoluteRoot, ref.source),
      readSlide,
    );
    const revision = documentRevision(result.sourceVersion, result.document);
    slides.push(result.document);
    slideEntries.push({
      referenceId: ref.id,
      source: ref.source,
      slide: result.document,
      revision,
    });
    if (!(ref.id in slideSources)) {
      slideSources[ref.id] = ref.source;
      slideRevisions[ref.id] = revision;
      slideSourceVersions[ref.id] = result.sourceVersion;
    }
  }
  const sourceVersions = {
    manifest: manifestResult.sourceVersion,
    slides: slideSourceVersions,
  };
  return {
    root: absoluteRoot,
    manifest,
    slides,
    slideEntries,
    slideSources,
    slideRevisions,
    revision: contentRevision({ manifest, slides, sourceVersions }),
    sourceVersions,
  };
}

const writeQueues = new Map<string, Promise<void>>();

async function withWriteQueue<T>(
  key: string,
  action: () => Promise<T>,
): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolveQueue) => {
    release = resolveQueue;
  });
  const queued = previous.catch(() => undefined).then(() => current);
  writeQueues.set(key, queued);
  await previous.catch(() => undefined);
  try {
    return await action();
  } finally {
    release();
    if (writeQueues.get(key) === queued) writeQueues.delete(key);
  }
}

interface VerifiedWriteTarget {
  file: string;
  realParent: string;
}

async function verifyWriteTarget(
  root: string,
  source: string,
): Promise<VerifiedWriteTarget> {
  const file = resolveInside(root, source);
  const [realRoot, realParent] = await Promise.all([
    realpath(resolve(root)),
    realpath(dirname(file)),
  ]);
  if (escapes(realRoot, realParent))
    throw new Error(`Symlinked parent escapes project: ${source}`);
  const info = await lstat(file);
  if (info.isSymbolicLink())
    throw new Error(`Slide source cannot be a symlink: ${source}`);
  const realFile = await realpath(file);
  if (escapes(realRoot, realFile))
    throw new Error(`Slide source escapes project: ${source}`);
  return { file, realParent };
}

async function atomicJsonWrite(
  root: string,
  source: string,
  value: unknown,
  expectedRevision: string,
  readCurrent: (value: unknown) => MigrationResult<unknown>,
): Promise<void> {
  const initial = await verifyWriteTarget(root, source);
  const temporary = `${initial.file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    const current = readCurrent(
      JSON.parse(await readFile(initial.file, "utf8")),
    );
    const actual = documentRevision(current.sourceVersion, current.document);
    if (actual !== expectedRevision)
      throw new RevisionConflictError(expectedRevision, actual);
    const finalTarget = await verifyWriteTarget(root, source);
    if (
      finalTarget.file !== initial.file ||
      finalTarget.realParent !== initial.realParent
    )
      throw new Error(`Project source parent changed during save: ${source}`);
    await rename(temporary, finalTarget.file);
  } finally {
    await rm(temporary, { force: true });
  }
}

function persistedSlideForVersion(
  slide: SlideDocumentV2,
  sourceVersion: 1 | 2,
): SlideDocumentV2 | import("./schema-v1.js").SlideDocumentV1 {
  return sourceVersion === 1 ? slideV2ToV1(slide) : slide;
}

function validateCandidateProjectSlide(
  snapshot: CanonicalProjectSnapshot,
  slideId: string,
  slide: SlideDocumentV2,
): void {
  resolveProject({
    ...snapshot,
    slides: snapshot.slides.map((item, index) =>
      snapshot.slideEntries[index]?.referenceId === slideId ? slide : item,
    ),
    slideEntries: snapshot.slideEntries.map((entry) =>
      entry.referenceId === slideId ? { ...entry, slide } : entry,
    ),
  });
}

export async function saveSlide(
  root: string,
  slideId: string,
  slide: SlideDocumentV2,
  expectedRevision: string,
): Promise<{ slide: SlideDocumentV2; revision: string }> {
  const canonicalRoot = await realpath(resolve(root));
  return withWriteQueue(canonicalRoot, async () => {
    const snapshot = await loadProject(canonicalRoot);
    assertProjectIdentity(snapshot);
    const entry = snapshot.slideEntries.find(
      (item) => item.referenceId === slideId,
    );
    if (!entry) throw new Error(`Unknown slide: ${slideId}`);
    if (entry.revision !== expectedRevision)
      throw new RevisionConflictError(expectedRevision, entry.revision);
    const parsed = slideV2Schema.parse(slide);
    if (parsed.id !== slideId) throw new Error("Slide id cannot change");
    validateCandidateProjectSlide(snapshot, slideId, parsed);
    const sourceVersion = snapshot.sourceVersions.slides[slideId]!;
    const persisted = persistedSlideForVersion(parsed, sourceVersion);
    await atomicJsonWrite(
      snapshot.root,
      entry.source,
      persisted,
      expectedRevision,
      readSlide,
    );
    return {
      slide: parsed,
      revision: documentRevision(sourceVersion, parsed),
    };
  });
}

export async function applyOperations(
  root: string,
  slideId: string,
  operations: SlideOperation[] | unknown,
  expectedRevision: string,
): Promise<{
  slide: SlideDocumentV2;
  revision: string;
  inverseOperations: SlideOperation[];
  noOp: boolean;
}> {
  const parsedOperations = slideOperationsSchema.parse(operations);
  const snapshot = await loadProject(root);
  assertProjectIdentity(snapshot);
  const entry = snapshot.slideEntries.find(
    (item) => item.referenceId === slideId,
  );
  if (!entry) throw new Error(`Unknown slide: ${slideId}`);
  if (entry.revision !== expectedRevision)
    throw new RevisionConflictError(expectedRevision, entry.revision);
  const prepared = prepareSlideOperations(entry.slide, parsedOperations);
  const saved = await saveSlide(
    root,
    slideId,
    prepared.slide,
    expectedRevision,
  );
  return {
    ...saved,
    inverseOperations: prepared.inverseOperations,
    noOp: prepared.noOp,
  };
}

export async function preflightOperations(
  root: string,
  slideId: string,
  operations: SlideOperation[] | unknown,
  expectedRevision: string,
): Promise<
  SlideOperationsPreflight & {
    readonly revision: string;
    readonly capabilities: typeof slideOperationCapabilities;
  }
> {
  const snapshot = await loadProject(root);
  assertProjectIdentity(snapshot);
  const entry = snapshot.slideEntries.find(
    (item) => item.referenceId === slideId,
  );
  if (!entry) throw new Error(`Unknown slide: ${slideId}`);
  if (entry.revision !== expectedRevision)
    throw new RevisionConflictError(expectedRevision, entry.revision);
  const preflight = preflightSlideOperations(entry.slide, operations);
  if (preflight.applicable && preflight.slide) {
    const sourceVersion = snapshot.sourceVersions.slides[slideId]!;
    try {
      validateCandidateProjectSlide(snapshot, slideId, preflight.slide);
      persistedSlideForVersion(preflight.slide, sourceVersion);
    } catch (error) {
      return {
        applicable: false,
        issues: [
          {
            code:
              error instanceof Error &&
              error.name === "SchemaMigrationRequiredError"
                ? "schema.migration-required"
                : "project.resolution-invalid",
            message: error instanceof Error ? error.message : String(error),
          },
        ],
        revision: entry.revision,
        capabilities: slideOperationCapabilities,
      };
    }
  }
  return {
    ...preflight,
    revision: entry.revision,
    capabilities: slideOperationCapabilities,
  };
}

export async function projectFileExists(
  root: string,
  projectRelativePath: string,
): Promise<boolean> {
  try {
    const target = await resolveExistingInside(root, projectRelativePath);
    const info = await stat(target);
    return info.isFile();
  } catch {
    return false;
  }
}

export async function loadVariableOverrides(
  file: string,
  declarations: DeckManifestV2["variables"],
): Promise<VariableOverrides> {
  const value = await parseJsonFile(file);
  return parseVariableOverrides(value, declarations);
}

type MigrationReplacementState = "staged" | "backed-up" | "replaced";

interface MigrationReplacement {
  source: string;
  file: string;
  realParent: string;
  newBytes: string;
  expectedRevision: string;
  replacementRevision: string;
  reader: (value: unknown) => MigrationResult<unknown>;
  stage: string;
  backup: string;
  state: MigrationReplacementState;
}

async function atomicTextWrite(file: string, value: string): Promise<void> {
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, value, "utf8");
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function writeMigrationJournal(
  file: string,
  id: string,
  replacements: readonly MigrationReplacement[],
): Promise<void> {
  await atomicTextWrite(
    file,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        id,
        updatedAt: new Date().toISOString(),
        replacements: replacements.map((replacement) => ({
          source: replacement.source,
          file: replacement.file,
          stage: replacement.stage,
          backup: replacement.backup,
          state: replacement.state,
        })),
      },
      null,
      2,
    )}\n`,
  );
}

function revisionForBytes(
  bytes: string,
  reader: (value: unknown) => MigrationResult<unknown>,
): string {
  const current = reader(JSON.parse(bytes));
  return documentRevision(current.sourceVersion, current.document);
}

async function assertMigrationTargetUnchanged(
  root: string,
  replacement: MigrationReplacement,
): Promise<void> {
  const target = await verifyWriteTarget(root, replacement.source);
  if (
    target.file !== replacement.file ||
    target.realParent !== replacement.realParent
  )
    throw new Error(
      `Project source target changed during migration: ${replacement.source}`,
    );
  const actualRevision = revisionForBytes(
    await readFile(replacement.file, "utf8"),
    replacement.reader,
  );
  if (actualRevision !== replacement.expectedRevision)
    throw new RevisionConflictError(
      replacement.expectedRevision,
      actualRevision,
    );
}

async function validateReplacementBytes(
  replacement: MigrationReplacement,
): Promise<void> {
  const staged = replacement.reader(
    JSON.parse(await readFile(replacement.stage, "utf8")),
  );
  const stagedRevision = documentRevision(
    staged.sourceVersion,
    staged.document,
  );
  if (
    staged.sourceVersion !== 2 ||
    stagedRevision !== replacement.replacementRevision
  )
    throw new Error(`Invalid staged migration for ${replacement.source}`);
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

async function assertMigrationParentUnchanged(
  root: string,
  replacement: MigrationReplacement,
): Promise<void> {
  const [realRoot, realParent] = await Promise.all([
    realpath(resolve(root)),
    realpath(dirname(replacement.file)),
  ]);
  if (escapes(realRoot, realParent) || realParent !== replacement.realParent)
    throw new Error(
      `Project source parent changed during migration: ${replacement.source}`,
    );
}

async function assertRollbackCanReplace(
  root: string,
  replacement: MigrationReplacement,
): Promise<void> {
  const target = await verifyWriteTarget(root, replacement.source);
  if (
    target.file !== replacement.file ||
    target.realParent !== replacement.realParent
  )
    throw new Error(
      `Rollback target changed during migration: ${replacement.source}`,
    );
  const info = await lstat(replacement.file);
  if (info.isSymbolicLink())
    throw new Error(`Rollback target became a symlink: ${replacement.source}`);
  const actualRevision = revisionForBytes(
    await readFile(replacement.file, "utf8"),
    replacement.reader,
  );
  if (actualRevision !== replacement.replacementRevision)
    throw new Error(
      `Rollback target changed after migration replacement: ${replacement.source}`,
    );
}

async function rollbackMigrationReplacements(
  root: string,
  replacements: readonly MigrationReplacement[],
): Promise<unknown[]> {
  const errors: unknown[] = [];
  for (const replacement of [...replacements].reverse()) {
    try {
      if (replacement.state === "replaced") {
        await assertRollbackCanReplace(root, replacement);
        const discarded = `${replacement.file}.${process.pid}.${randomUUID()}.rollback-discard.tmp`;
        await rename(replacement.file, discarded);
        try {
          await rename(replacement.backup, replacement.file);
        } catch (error) {
          await rename(discarded, replacement.file).catch(() => undefined);
          throw error;
        }
        await rm(discarded, { force: true });
      } else if (replacement.state === "backed-up") {
        await assertMigrationParentUnchanged(root, replacement);
        try {
          await lstat(replacement.file);
          throw new Error(
            `Rollback target was recreated before restore: ${replacement.source}`,
          );
        } catch (error) {
          if (!isEnoent(error)) throw error;
        }
        await rename(replacement.backup, replacement.file);
      }
      replacement.state = "staged";
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

async function cleanupMigrationFiles(
  replacements: readonly MigrationReplacement[],
  journalPath: string,
): Promise<void> {
  await Promise.all([
    ...replacements.flatMap((replacement) => [
      rm(replacement.stage, { force: true }),
      rm(replacement.backup, { force: true }),
    ]),
    rm(journalPath, { force: true }),
  ]);
}

export async function migrateProject(root: string): Promise<{
  changed: boolean;
  schemaVersion: 2;
  files: string[];
  revision: string;
}> {
  const canonicalRoot = await realpath(resolve(root));
  return withWriteQueue(canonicalRoot, async () => {
    const snapshot = await loadProject(canonicalRoot);
    assertProjectIdentity(snapshot);
    const files: string[] = [];
    const replacements: MigrationReplacement[] = [];
    const addReplacement = async (
      source: string,
      value: unknown,
      expectedRevision: string,
      reader: (value: unknown) => MigrationResult<unknown>,
    ) => {
      const target = await verifyWriteTarget(snapshot.root, source);
      const id = `${process.pid}.${randomUUID()}`;
      const newBytes = `${JSON.stringify(value, null, 2)}\n`;
      replacements.push({
        source,
        file: target.file,
        realParent: target.realParent,
        newBytes,
        expectedRevision,
        replacementRevision: documentRevision(2, value),
        reader,
        stage: `${target.file}.${id}.migrate-new.tmp`,
        backup: `${target.file}.${id}.migrate-backup.tmp`,
        state: "staged",
      });
      files.push(source);
    };

    for (const entry of snapshot.slideEntries) {
      if (snapshot.sourceVersions.slides[entry.referenceId] === 2) continue;
      await addReplacement(
        entry.source,
        entry.slide,
        entry.revision,
        readSlide,
      );
    }
    if (snapshot.sourceVersions.manifest === 1)
      await addReplacement(
        "hyperslides.json",
        snapshot.manifest,
        documentRevision(snapshot.sourceVersions.manifest, snapshot.manifest),
        readManifest,
      );
    if (replacements.length === 0)
      return {
        changed: false,
        schemaVersion: 2 as const,
        files: [],
        revision: snapshot.revision,
      };

    const journalId = randomUUID();
    const journalPath = resolve(
      canonicalRoot,
      `.hyperslides-migration-${journalId}.journal.json`,
    );
    let rollbackFailed = false;
    try {
      for (const replacement of replacements) {
        await writeFile(replacement.stage, replacement.newBytes, "utf8");
        await validateReplacementBytes(replacement);
      }
      await writeMigrationJournal(journalPath, journalId, replacements);
      for (const replacement of replacements) {
        await assertMigrationTargetUnchanged(snapshot.root, replacement);
        await rename(replacement.file, replacement.backup);
        replacement.state = "backed-up";
        await writeMigrationJournal(journalPath, journalId, replacements);
        await rename(replacement.stage, replacement.file);
        replacement.state = "replaced";
        await writeMigrationJournal(journalPath, journalId, replacements);
        await verifyWriteTarget(snapshot.root, replacement.source);
        const liveRevision = revisionForBytes(
          await readFile(replacement.file, "utf8"),
          replacement.reader,
        );
        if (liveRevision !== replacement.replacementRevision)
          throw new Error(`Invalid live migration for ${replacement.source}`);
      }
    } catch (error) {
      const rollbackErrors = await rollbackMigrationReplacements(
        snapshot.root,
        replacements,
      );
      rollbackFailed = rollbackErrors.length > 0;
      if (rollbackFailed)
        throw new ProjectMigrationRollbackError(
          error,
          rollbackErrors,
          journalPath,
        );
      throw error;
    } finally {
      if (!rollbackFailed)
        await cleanupMigrationFiles(replacements, journalPath);
    }
    const migrated = await loadProject(canonicalRoot);
    return {
      changed: true,
      schemaVersion: 2 as const,
      files,
      revision: migrated.revision,
    };
  });
}
