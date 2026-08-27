import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { applyOperations, loadProject } from "@hyperslides/core/node";
import { checkProject } from "@hyperslides/core";
import { exportProject } from "@hyperslides/pptx";
import { initProject } from "../../packages/cli/dist/init.js";

it("runs init → edit → check → export", async () => {
  const parent = await mkdtemp(join(tmpdir(), "hyperslides-flow-"));
  const root = join(parent, "customer-story");
  await initProject(root, { name: "Customer Story" });
  let project = await loadProject(root);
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
  const report = await checkProject(project);
  expect(report.errors).toBe(0);
  const result = await exportProject(
    project,
    join(root, "renders", "customer-story.pptx"),
  );
  expect(result.verification.valid).toBe(true);
  expect(result.slideCount).toBe(2);
});

it("runs standard-layout init → check → export without out-of-bounds elements", async () => {
  const parent = await mkdtemp(join(tmpdir(), "hyperslides-standard-"));
  const root = join(parent, "standard-deck");
  await initProject(root, { name: "Standard Deck", layout: "standard" });
  const project = await loadProject(root);
  expect(project.manifest.layout).toEqual({ width: 10, height: 7.5 });
  const report = await checkProject(project);
  expect(report.errors).toBe(0);
  const result = await exportProject(
    project,
    join(root, "renders", "standard-deck.pptx"),
  );
  expect(result.verification.valid).toBe(true);
  expect(result.slideCount).toBe(2);
});
