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
import {
  deckManifestSchema,
  slideSchema,
  type DeckManifest,
  type SlideDocument,
} from "./schema.js";
import {
  applySlideOperations,
  slideOperationsSchema,
  type SlideOperation,
} from "./operations.js";

export class ProjectValidationError extends Error {
  constructor(
    public readonly source: string,
    public readonly issues: string[],
  ) {
    super(`Invalid HyperSlides source ${source}: ${issues.join("; ")}`);
    this.name = "ProjectValidationError";
  }
}

export class ProjectIdentityError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid slide identity: ${issues.join("; ")}`);
    this.name = "ProjectIdentityError";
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

export interface ProjectSlideEntry {
  referenceId: string;
  source: string;
  slide: SlideDocument;
  revision: string;
}

export interface ProjectSnapshot {
  root: string;
  manifest: DeckManifest;
  slides: SlideDocument[];
  slideEntries: ProjectSlideEntry[];
  /** Maps manifest reference IDs to sources. */
  slideSources: Record<string, string>;
  /** Maps manifest reference IDs to content revisions. */
  slideRevisions: Record<string, string>;
  revision: string;
}

export function contentRevision(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex")
    .slice(0, 16);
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

async function parseJson<T>(
  file: string,
  parser: { parse(value: unknown): T },
): Promise<T> {
  const raw = await readFile(file, "utf8");
  try {
    return parser.parse(JSON.parse(raw));
  } catch (error) {
    const issues =
      error instanceof ZodError
        ? error.issues.map(
            (issue) => `${issue.path.join(".")}: ${issue.message}`,
          )
        : [error instanceof Error ? error.message : String(error)];
    throw new ProjectValidationError(file, issues);
  }
}

export async function loadProject(root: string): Promise<ProjectSnapshot> {
  const absoluteRoot = resolve(root);
  const manifest = await parseJson(
    await resolveExistingInside(absoluteRoot, "hyperslides.json"),
    deckManifestSchema,
  );
  const slides: SlideDocument[] = [];
  const slideEntries: ProjectSlideEntry[] = [];
  const slideSources: Record<string, string> = {};
  const slideRevisions: Record<string, string> = {};
  for (const ref of manifest.slides) {
    const slide = await parseJson(
      await resolveExistingInside(absoluteRoot, ref.source),
      slideSchema,
    );
    const revision = contentRevision(slide);
    slides.push(slide);
    slideEntries.push({
      referenceId: ref.id,
      source: ref.source,
      slide,
      revision,
    });
    // Preserve the first mapping so malformed duplicate references cannot
    // silently redirect a write to a later source.
    if (!(ref.id in slideSources)) {
      slideSources[ref.id] = ref.source;
      slideRevisions[ref.id] = revision;
    }
  }
  return {
    root: absoluteRoot,
    manifest,
    slides,
    slideEntries,
    slideSources,
    slideRevisions,
    revision: contentRevision({ manifest, slides }),
  };
}

export function projectIdentityIssues(snapshot: ProjectSnapshot): string[] {
  const issues: string[] = [];
  const referenceIds = new Set<string>();
  const documentIds = new Set<string>();
  for (const entry of snapshot.slideEntries) {
    if (referenceIds.has(entry.referenceId))
      issues.push(`Duplicate manifest slide reference: ${entry.referenceId}`);
    referenceIds.add(entry.referenceId);
    if (entry.slide.id !== entry.referenceId)
      issues.push(
        `Slide ${entry.source} declares id ${entry.slide.id}, expected ${entry.referenceId}`,
      );
    if (documentIds.has(entry.slide.id))
      issues.push(`Duplicate slide document id: ${entry.slide.id}`);
    documentIds.add(entry.slide.id);
  }
  return issues;
}

export function assertProjectIdentity(snapshot: ProjectSnapshot): void {
  const issues = projectIdentityIssues(snapshot);
  if (issues.length) throw new ProjectIdentityError(issues);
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

async function atomicSlideWrite(
  root: string,
  source: string,
  value: SlideDocument,
  expectedRevision: string,
): Promise<void> {
  const initial = await verifyWriteTarget(root, source);
  const temporary = `${initial.file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");

    // Catch a non-cooperating external editor that changed the source after
    // the queued revision check but before replacement.
    const current = await parseJson(initial.file, slideSchema);
    const actual = contentRevision(current);
    if (actual !== expectedRevision)
      throw new RevisionConflictError(expectedRevision, actual);

    const finalTarget = await verifyWriteTarget(root, source);
    if (
      finalTarget.file !== initial.file ||
      finalTarget.realParent !== initial.realParent
    )
      throw new Error(`Slide source parent changed during save: ${source}`);
    await rename(temporary, finalTarget.file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function saveSlide(
  root: string,
  slideId: string,
  slide: SlideDocument,
  expectedRevision: string,
): Promise<{ slide: SlideDocument; revision: string }> {
  const canonicalRoot = await realpath(resolve(root));
  const queueKey = `${canonicalRoot}\0${slideId}`;
  return withWriteQueue(queueKey, async () => {
    const snapshot = await loadProject(canonicalRoot);
    assertProjectIdentity(snapshot);
    const entry = snapshot.slideEntries.find(
      (item) => item.referenceId === slideId,
    );
    if (!entry) throw new Error(`Unknown slide: ${slideId}`);
    if (entry.revision !== expectedRevision)
      throw new RevisionConflictError(expectedRevision, entry.revision);
    const parsed = slideSchema.parse(slide);
    if (parsed.id !== slideId) throw new Error("Slide id cannot change");
    await atomicSlideWrite(
      snapshot.root,
      entry.source,
      parsed,
      expectedRevision,
    );
    return { slide: parsed, revision: contentRevision(parsed) };
  });
}

export async function applyOperations(
  root: string,
  slideId: string,
  operations: SlideOperation[] | unknown,
  expectedRevision: string,
): Promise<{ slide: SlideDocument; revision: string }> {
  const parsedOperations = slideOperationsSchema.parse(operations);
  const snapshot = await loadProject(root);
  assertProjectIdentity(snapshot);
  const entry = snapshot.slideEntries.find(
    (item) => item.referenceId === slideId,
  );
  if (!entry) throw new Error(`Unknown slide: ${slideId}`);
  return saveSlide(
    root,
    slideId,
    applySlideOperations(entry.slide, parsedOperations),
    expectedRevision,
  );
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
