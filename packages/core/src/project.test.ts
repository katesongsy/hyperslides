import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  applyOperations,
  loadProject,
  migrateProject,
  preflightOperations,
  ProjectIdentityError,
  ProjectValidationError,
  resolveExistingInside,
  RevisionConflictError,
  saveSlide,
} from "./project.js";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "hyperslides-core-"));
  await mkdir(join(root, "slides"));
  const manifest = {
    schemaVersion: 1,
    id: "deck",
    title: "Deck",
    layout: { width: 10, height: 5.625 },
    theme: {
      fonts: { heading: "Aptos", body: "Aptos" },
      colors: { background: "FFFFFF", text: "111111", accent: "6655DD" },
    },
    slides: [{ id: "one", source: "slides/one.json" }],
  };
  const slide = {
    schemaVersion: 1,
    id: "one",
    name: "One",
    elements: [
      { id: "title", type: "text", x: 1, y: 1, w: 5, h: 1, text: "Original" },
    ],
  };
  await writeFile(join(root, "hyperslides.json"), JSON.stringify(manifest));
  await writeFile(join(root, "slides/one.json"), JSON.stringify(slide));
  return root;
}

it("rejects a stale write instead of losing an external edit", async () => {
  const root = await fixture();
  const first = await loadProject(root);
  const slide = first.slides[0]!;
  await saveSlide(
    root,
    "one",
    { ...slide, name: "External" },
    first.slideRevisions.one!,
  );
  await expect(
    saveSlide(
      root,
      "one",
      { ...slide, name: "Studio" },
      first.slideRevisions.one!,
    ),
  ).rejects.toBeInstanceOf(RevisionConflictError);
});

it("serializes concurrent same-revision writes and persists the winner", async () => {
  const root = await fixture();
  const first = await loadProject(root);
  const slide = first.slides[0]!;
  const results = await Promise.allSettled([
    saveSlide(
      root,
      "one",
      { ...slide, name: "Save A" },
      first.slideRevisions.one!,
    ),
    saveSlide(
      root,
      "one",
      { ...slide, name: "Save B" },
      first.slideRevisions.one!,
    ),
  ]);
  const fulfilled = results.filter(
    (
      result,
    ): result is PromiseFulfilledResult<
      Awaited<ReturnType<typeof saveSlide>>
    > => result.status === "fulfilled",
  );
  const rejected = results.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  expect(fulfilled).toHaveLength(1);
  expect(rejected).toHaveLength(1);
  expect(rejected[0]!.reason).toBeInstanceOf(RevisionConflictError);
  const persisted = await loadProject(root);
  expect(persisted.slides[0]!.name).toBe(fulfilled[0]!.value.slide.name);
});

it("serializes concurrent writes across real and symlinked root paths", async () => {
  const root = await fixture();
  const aliasParent = await mkdtemp(join(tmpdir(), "hyperslides-alias-"));
  const alias = join(aliasParent, "project");
  await symlink(root, alias, "dir");
  const first = await loadProject(root);
  const slide = first.slides[0]!;
  const results = await Promise.allSettled([
    saveSlide(
      root,
      "one",
      { ...slide, name: "Real root" },
      first.slideRevisions.one!,
    ),
    saveSlide(
      alias,
      "one",
      { ...slide, name: "Symlink root" },
      first.slideRevisions.one!,
    ),
  ]);
  const fulfilled = results.filter(
    (
      result,
    ): result is PromiseFulfilledResult<
      Awaited<ReturnType<typeof saveSlide>>
    > => result.status === "fulfilled",
  );
  const rejected = results.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  expect(fulfilled).toHaveLength(1);
  expect(rejected).toHaveLength(1);
  expect(rejected[0]!.reason).toBeInstanceOf(RevisionConflictError);
  const persisted = await loadProject(root);
  expect(persisted.slides[0]!.name).toBe(fulfilled[0]!.value.slide.name);
});

it("keys metadata by manifest reference and blocks malformed identities", async () => {
  const root = await fixture();
  const manifest = JSON.parse(
    await readFile(join(root, "hyperslides.json"), "utf8"),
  );
  manifest.slides = [
    { id: "a", source: "slides/one.json" },
    { id: "b", source: "slides/two.json" },
  ];
  const duplicate = {
    schemaVersion: 1,
    id: "duplicate",
    name: "Duplicate",
    elements: [],
  };
  await writeFile(join(root, "hyperslides.json"), JSON.stringify(manifest));
  await writeFile(join(root, "slides/one.json"), JSON.stringify(duplicate));
  await writeFile(join(root, "slides/two.json"), JSON.stringify(duplicate));
  const snapshot = await loadProject(root);
  expect(snapshot.slideSources).toEqual({
    a: "slides/one.json",
    b: "slides/two.json",
  });
  const beforeB = await readFile(join(root, "slides/two.json"), "utf8");
  await expect(
    applyOperations(root, "a", [], snapshot.slideRevisions.a!),
  ).rejects.toBeInstanceOf(ProjectIdentityError);
  expect(await readFile(join(root, "slides/two.json"), "utf8")).toBe(beforeB);
});

it("rejects symlinks that escape the project", async () => {
  const root = await fixture();
  const outside = await mkdtemp(join(tmpdir(), "hyperslides-outside-"));
  await writeFile(join(outside, "secret.png"), "secret");
  await mkdir(join(root, "assets"));
  await symlink(
    join(outside, "secret.png"),
    join(root, "assets", "secret.png"),
  );
  await expect(
    resolveExistingInside(root, "assets/secret.png"),
  ).rejects.toThrow("Symlink escapes project");
});

it("rejects a slide parent redirected outside after an earlier load", async () => {
  const root = await fixture();
  const first = await loadProject(root);
  const outside = await mkdtemp(join(tmpdir(), "hyperslides-outside-slides-"));
  await writeFile(join(outside, "one.json"), JSON.stringify(first.slides[0]));
  await rename(join(root, "slides"), join(root, "slides-original"));
  await symlink(outside, join(root, "slides"));
  await expect(
    saveSlide(
      root,
      "one",
      { ...first.slides[0]!, name: "Escaped" },
      first.slideRevisions.one!,
    ),
  ).rejects.toThrow("Symlink escapes project");
  expect(
    JSON.parse(await readFile(join(outside, "one.json"), "utf8")).name,
  ).toBe("One");
});

it("loads v1 as canonical v2 but preserves schemaVersion 1 on representable writes", async () => {
  const root = await fixture();
  const before = await loadProject(root);
  expect(before.manifest.schemaVersion).toBe(2);
  expect(before.sourceVersions).toEqual({ manifest: 1, slides: { one: 1 } });
  await saveSlide(
    root,
    "one",
    { ...before.slides[0]!, name: "Still V1" },
    before.slideRevisions.one!,
  );
  const persisted = JSON.parse(
    await readFile(join(root, "slides/one.json"), "utf8"),
  );
  expect(persisted.schemaVersion).toBe(1);
  expect(persisted.name).toBe("Still V1");
});

it("keeps empty animation results representable for v1 operations and preflight", async () => {
  const root = await fixture();
  const before = await loadProject(root);
  const operations = [
    {
      type: "add-animation",
      animation: {
        id: "temporary-enter",
        target: "title",
        cue: 0,
        effect: "fade-in",
      },
    },
    { type: "remove-animation", animationId: "temporary-enter" },
  ];
  await expect(
    preflightOperations(root, "one", operations, before.slideRevisions.one!),
  ).resolves.toMatchObject({ applicable: true, noOp: true });
  await expect(
    applyOperations(root, "one", operations, before.slideRevisions.one!),
  ).resolves.toMatchObject({ noOp: true });
  const persisted = JSON.parse(
    await readFile(join(root, "slides/one.json"), "utf8"),
  );
  expect(persisted.schemaVersion).toBe(1);
  expect(persisted).not.toHaveProperty("animations");
});

it("rejects non-v1-representable writes and reports migration-required preflight", async () => {
  const root = await fixture();
  const before = await loadProject(root);
  const operation = {
    type: "set-text-style",
    elementId: "title",
    style: { color: { role: "accent" } },
  };
  await expect(
    applyOperations(root, "one", [operation], before.slideRevisions.one!),
  ).rejects.toMatchObject({ code: "schema.migration-required" });
  await expect(
    preflightOperations(root, "one", [operation], before.slideRevisions.one!),
  ).resolves.toMatchObject({
    applicable: false,
    issues: [{ code: "schema.migration-required" }],
  });
});

it("checks stale revisions before preparing authoritative operations", async () => {
  const root = await fixture();
  const before = await loadProject(root);
  await saveSlide(
    root,
    "one",
    { ...before.slides[0]!, name: "External" },
    before.slideRevisions.one!,
  );
  await expect(
    applyOperations(
      root,
      "one",
      [{ type: "set-text", elementId: "missing", text: "After" }],
      before.slideRevisions.one!,
    ),
  ).rejects.toBeInstanceOf(RevisionConflictError);
});

it("rejects unresolved bindings before save, apply, or preflight persistence", async () => {
  const root = await fixture();
  await migrateProject(root);
  const before = await loadProject(root);
  const sourcePath = join(root, "slides/one.json");
  const beforeBytes = await readFile(sourcePath, "utf8");
  const beforeRevision = before.slideRevisions.one!;
  const invalidSlide = {
    ...before.slides[0]!,
    elements: [
      {
        ...before.slides[0]!.elements[0]!,
        type: "text" as const,
        text: { variable: "missing" },
      },
    ],
  };
  await expect(
    saveSlide(root, "one", invalidSlide, beforeRevision),
  ).rejects.toMatchObject({ code: "project.resolution-invalid" });
  await expect(
    applyOperations(
      root,
      "one",
      [
        {
          type: "set-text-style",
          elementId: "title",
          style: { fontSize: { variable: "missing" } },
        },
      ],
      beforeRevision,
    ),
  ).rejects.toMatchObject({ code: "project.resolution-invalid" });
  await expect(
    preflightOperations(
      root,
      "one",
      [
        {
          type: "set-text-style",
          elementId: "title",
          style: { fontSize: { variable: "missing" } },
        },
      ],
      beforeRevision,
    ),
  ).resolves.toMatchObject({
    applicable: false,
    issues: [{ code: "project.resolution-invalid" }],
    revision: beforeRevision,
  });
  expect(await readFile(sourcePath, "utf8")).toBe(beforeBytes);
  expect((await loadProject(root)).slideRevisions.one).toBe(beforeRevision);
});

it("aligns v1 slide source path safety with runtime project-relative paths", async () => {
  const root = await fixture();
  const manifest = JSON.parse(
    await readFile(join(root, "hyperslides.json"), "utf8"),
  );
  manifest.slides = [{ id: "one", source: "slides/foo..json" }];
  await writeFile(join(root, "hyperslides.json"), JSON.stringify(manifest));
  const slide = {
    schemaVersion: 1,
    id: "one",
    name: "One",
    elements: [],
  };
  await writeFile(join(root, "slides/foo..json"), JSON.stringify(slide));
  await expect(loadProject(root)).resolves.toMatchObject({
    slideSources: { one: "slides/foo..json" },
  });

  for (const unsafe of [
    "../secret.json",
    "slides/../secret.json",
    "slides\\..\\secret.json",
    "/tmp/secret.json",
    "\\secret.json",
    "C:\\secret.json",
  ]) {
    manifest.slides = [{ id: "one", source: unsafe }];
    await writeFile(join(root, "hyperslides.json"), JSON.stringify(manifest));
    await expect(loadProject(root), unsafe).rejects.toBeInstanceOf(
      ProjectValidationError,
    );
  }
});

it("explicitly migrates all project files to v2 and is idempotent", async () => {
  const root = await fixture();
  const before = await loadProject(root);
  const result = await migrateProject(root);
  expect(result).toMatchObject({
    changed: true,
    schemaVersion: 2,
    files: ["slides/one.json", "hyperslides.json"],
  });
  expect(result.revision).not.toBe(before.revision);
  expect(
    JSON.parse(await readFile(join(root, "hyperslides.json"), "utf8"))
      .schemaVersion,
  ).toBe(2);
  expect(
    JSON.parse(await readFile(join(root, "slides/one.json"), "utf8"))
      .schemaVersion,
  ).toBe(2);
  expect(
    (await readdir(root)).filter((name) =>
      name.includes("hyperslides-migration"),
    ),
  ).toEqual([]);
  await expect(migrateProject(root)).resolves.toMatchObject({
    changed: false,
    schemaVersion: 2,
    files: [],
  });
});

it("serializes concurrent migrations so only one writer changes files", async () => {
  const root = await fixture();
  const results = await Promise.allSettled([
    migrateProject(root),
    migrateProject(root),
  ]);
  expect(results.every((result) => result.status === "fulfilled")).toBe(true);
  const fulfilled = results as PromiseFulfilledResult<
    Awaited<ReturnType<typeof migrateProject>>
  >[];
  expect(fulfilled.map((result) => result.value.changed).sort()).toEqual([
    false,
    true,
  ]);
  expect(
    JSON.parse(await readFile(join(root, "hyperslides.json"), "utf8"))
      .schemaVersion,
  ).toBe(2);
});

it("ignores workflow intent files for canonical project revisions", async () => {
  const root = await fixture();
  const before = await loadProject(root);
  await writeFile(
    join(root, "hyperslides.intent.json"),
    JSON.stringify({
      schemaVersion: 1,
      deckId: "deck",
      brief: { audience: null, objective: "Draft", tone: null },
      progress: { status: "drafting", percent: 10, notes: "changed" },
      slides: [{ id: "one", status: "review", notes: "workflow only" }],
    }),
  );
  expect((await loadProject(root)).revision).toBe(before.revision);
  await writeFile(
    join(root, "hyperslides.intent.json"),
    JSON.stringify({ edited: true }),
  );
  expect((await loadProject(root)).revision).toBe(before.revision);
  await rm(join(root, "hyperslides.intent.json"));
  expect((await loadProject(root)).revision).toBe(before.revision);
});
