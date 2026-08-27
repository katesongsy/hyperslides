import {
  mkdtemp,
  mkdir,
  readFile,
  rename,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  applyOperations,
  loadProject,
  ProjectIdentityError,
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
