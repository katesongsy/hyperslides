import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { applyOperations, loadProject } from "@hyperslides/core/node";
import { checkProject, resolveProject } from "@hyperslides/core";
import { exportProject } from "@hyperslides/html";
import { initProject } from "../../packages/cli/dist/init.js";

it("runs init → edit → check → export", async () => {
  const parent = await mkdtemp(join(tmpdir(), "hyperslides-flow-"));
  const root = join(parent, "customer-story");
  const init = await initProject(root, { name: "Customer Story" });
  expect(init.intent).toBe("hyperslides.intent.json");
  expect(
    JSON.parse(await readFile(join(root, "hyperslides.json"), "utf8"))
      .schemaVersion,
  ).toBe(2);
  expect(
    JSON.parse(await readFile(join(root, "hyperslides.intent.json"), "utf8"))
      .deckId,
  ).toBe("customer-story");
  let project = await loadProject(root);
  const revisionBeforeIntent = project.revision;
  await writeFile(
    join(root, "hyperslides.intent.json"),
    JSON.stringify({ changed: true }),
  );
  expect((await loadProject(root)).revision).toBe(revisionBeforeIntent);
  await rm(join(root, "hyperslides.intent.json"));
  expect((await loadProject(root)).revision).toBe(revisionBeforeIntent);
  const title = project.slides.find((slide) => slide.id === "title")!;
  const saved = await applyOperations(
    root,
    title.id,
    [{ type: "set-text", elementId: "headline", text: "A changed title" }],
    project.slideRevisions[title.id]!,
  );
  expect(
    (
      saved.slide.elements.find((element) => element.id === "headline") as {
        text: string;
      }
    ).text,
  ).toBe("A changed title");
  project = await loadProject(root);
  const resolved = resolveProject(project);
  const report = await checkProject(resolved);
  expect(report.errors).toBe(0);
  expect(
    report.diagnostics.filter((item) => item.code === "text.contrast-minimum"),
  ).toEqual([]);
  const result = await exportProject(
    resolved,
    join(root, "renders", "customer-story.html"),
  );
  expect(result.verification.selfContained).toBe(true);
  expect(result.verification.byteLength).toBeGreaterThan(1024);
  expect(result.slideCount).toBe(2);
});

it("runs standard-layout init → check → export without out-of-bounds elements", async () => {
  const parent = await mkdtemp(join(tmpdir(), "hyperslides-standard-"));
  const root = join(parent, "standard-deck");
  await initProject(root, { name: "Standard Deck", layout: "standard" });
  const project = await loadProject(root);
  expect(project.manifest.layout).toEqual({ width: 10, height: 7.5 });
  const resolved = resolveProject(project);
  const report = await checkProject(resolved);
  expect(report.errors).toBe(0);
  expect(
    report.diagnostics.filter((item) => item.code === "text.contrast-minimum"),
  ).toEqual([]);
  const result = await exportProject(
    resolved,
    join(root, "renders", "standard-deck.html"),
  );
  expect(result.verification.selfContained).toBe(true);
  expect(result.verification.byteLength).toBeGreaterThan(1024);
  expect(result.slideCount).toBe(2);
});
