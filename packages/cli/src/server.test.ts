import { mkdtemp, readFile, writeFile, mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import {
  patchReloadConflict,
  startPreviewServer,
  type PreviewServer,
} from "./server.js";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "hyperslides-server-"));
  await mkdir(join(root, "slides"));
  await mkdir(join(root, "assets"));
  await mkdir(join(root, "assets", "directory.png"));
  await writeFile(join(root, "assets", "public.txt"), "asset bytes");
  await writeFile(
    join(root, ".hyperslides-migration-test.journal.json"),
    "journal secret",
  );
  await writeFile(
    join(root, "hyperslides.json"),
    JSON.stringify(
      {
        schemaVersion: 2,
        id: "deck",
        title: "Deck",
        layout: { width: 13.333, height: 7.5 },
        theme: {
          fonts: { heading: "Aptos Display", body: "Aptos" },
          colors: {
            background: "FFFFFF",
            surface: "FFFFFF",
            text: "111111",
            mutedText: "666666",
            accent: "6558D3",
          },
        },
        variables: {
          headline: { type: "string", default: "Default" },
          motionDuration: { type: "number", default: 0.6 },
          motionDelay: { type: "number", default: 0.1 },
          unusedSecret: { type: "string", default: "UNUSED_SECRET" },
        },
        slides: [{ id: "one", source: "slides/one.json" }],
      },
      null,
      2,
    ),
  );
  await writeFile(
    join(root, "slides/one.json"),
    JSON.stringify(
      {
        schemaVersion: 2,
        id: "one",
        name: "One",
        background: { color: { role: "background" } },
        animations: [
          {
            id: "title-enter",
            target: "title",
            cue: 0,
            effect: "fade-up",
            duration: { variable: "motionDuration" },
          },
          {
            id: "title-emphasis",
            target: "title",
            cue: 1,
            effect: "scale-in",
            delay: { variable: "motionDelay" },
          },
        ],
        elements: [
          {
            id: "title",
            type: "text",
            x: 1,
            y: 1,
            w: 4,
            h: 1,
            text: { variable: "headline" },
            style: { color: { role: "text" }, fontSize: 24 },
          },
        ],
      },
      null,
      2,
    ),
  );
  return root;
}

async function json(url: string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  return { response, body: await response.json() };
}

describe("preview server API", () => {
  let server: PreviewServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it("returns resolved literals with source/revision metadata and binding paths", async () => {
    const root = await fixture();
    server = await startPreviewServer(root, "127.0.0.1", 0);

    const project = await json(`${server.url}/api/v1/project`);
    expect(project.response.status).toBe(200);
    expect(project.body.sourceRevision).toBeTypeOf("string");
    expect(project.body.resolutionRevision).toBeTypeOf("string");
    expect(project.body.sourceVersions).toEqual({
      manifest: 2,
      slides: { one: 2 },
    });
    expect(project.body.manifest).not.toHaveProperty("variables");
    expect(JSON.stringify(project.body.manifest)).not.toContain(
      "UNUSED_SECRET",
    );

    const slide = await json(`${server.url}/api/v1/slides/one`);
    expect(slide.response.status).toBe(200);
    expect(slide.body.slide.elements[0].text).toBe("Default");
    expect(slide.body.slide.elements[0].style.color).toBe("111111");
    expect(slide.body.sourceRevision).toBe(slide.body.revision);
    expect(slide.body.sourceVersion).toBe(2);
    expect(slide.body.bindingPaths).toContain("elements[0].text");
    expect(slide.body.bindingPaths).toContain("animations[0].duration");
  });

  it("patches one animation effect without losing records or timing bindings", async () => {
    const root = await fixture();
    server = await startPreviewServer(root, "127.0.0.1", 0);
    const before = await json(`${server.url}/api/v1/slides/one`);
    const patched = await json(`${server.url}/api/v1/slides/one`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedRevision: before.body.sourceRevision,
        operations: [
          {
            type: "set-animation-effect",
            animationId: "title-enter",
            effect: "slide-left",
          },
        ],
      }),
    });
    expect(patched.response.status).toBe(200);
    const source = JSON.parse(
      await readFile(join(root, "slides/one.json"), "utf8"),
    );
    expect(source.animations).toHaveLength(2);
    expect(source.animations[0]).toMatchObject({
      id: "title-enter",
      effect: "slide-left",
      duration: { variable: "motionDuration" },
    });
    expect(source.animations[1]).toMatchObject({
      id: "title-emphasis",
      delay: { variable: "motionDelay" },
    });
  });

  it("preflights without writing and keeps authoritative PATCH revision checks", async () => {
    const root = await fixture();
    server = await startPreviewServer(root, "127.0.0.1", 0);
    const beforeBytes = await readFile(join(root, "slides/one.json"), "utf8");
    const before = await json(`${server.url}/api/v1/slides/one`);
    const revision = before.body.sourceRevision;

    const preflight = await json(`${server.url}/api/v1/slides/one/preflight`, {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: revision,
        operations: [{ type: "set-text", elementId: "title", text: "Nope" }],
      }),
    });
    expect(preflight.response.status).toBe(200);
    expect(preflight.body.applicable).toBe(false);
    expect(preflight.body.issues[0].code).toBe("binding.read-only");
    expect(await readFile(join(root, "slides/one.json"), "utf8")).toBe(
      beforeBytes,
    );

    const firstPatch = await json(`${server.url}/api/v1/slides/one`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedRevision: revision,
        operations: [
          {
            type: "set-element-bounds",
            elementId: "title",
            bounds: { x: 2, y: 1, w: 4, h: 1 },
          },
        ],
      }),
    });
    expect(firstPatch.response.status).toBe(200);
    expect(firstPatch.body.inverseOperations[0].type).toBe(
      "set-element-bounds",
    );
    expect(firstPatch.body.sourceRevision).not.toBe(revision);
    expect(firstPatch.body.bindingPaths).toContain("elements[0].text");

    const stalePatch = await json(`${server.url}/api/v1/slides/one`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedRevision: revision,
        operations: [
          {
            type: "set-element-bounds",
            elementId: "title",
            bounds: { x: 3, y: 1, w: 4, h: 1 },
          },
        ],
      }),
    });
    expect(stalePatch.response.status).toBe(409);
    expect(stalePatch.body.error.code).toBe("revision.conflict");
    expect(stalePatch.body.error.actualRevision).toBe(
      firstPatch.body.sourceRevision,
    );
  });

  it("serves only regular files from the project assets directory", async () => {
    const root = await fixture();
    await symlink(
      "../hyperslides.json",
      join(root, "assets", "manifest-link.json"),
    );
    await symlink("public.txt", join(root, "assets", "public-link.txt"));
    server = await startPreviewServer(root, "127.0.0.1", 0);

    const ok = await fetch(`${server.url}/api/v1/assets/assets/public.txt`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("asset bytes");

    for (const path of [
      "hyperslides.json",
      "slides/one.json",
      ".hyperslides-migration-test.journal.json",
      "assets/directory.png",
      "assets/manifest-link.json",
      "assets/public-link.txt",
    ]) {
      const blocked = await fetch(`${server.url}/api/v1/assets/${path}`);
      expect(blocked.status).toBe(404);
    }
  });

  it("requires check and export assets to be regular files", async () => {
    const root = await fixture();
    const source = JSON.parse(
      await readFile(join(root, "slides/one.json"), "utf8"),
    );
    source.elements.push({
      id: "photo",
      type: "image",
      x: 6,
      y: 1,
      w: 2,
      h: 2,
      src: "assets/directory.png",
      fit: "contain",
      alt: "Directory asset",
    });
    await writeFile(
      join(root, "slides/one.json"),
      JSON.stringify(source, null, 2),
    );
    server = await startPreviewServer(root, "127.0.0.1", 0);

    const check = await json(`${server.url}/api/v1/check`, { method: "POST" });
    expect(check.response.status).toBe(200);
    expect(check.body.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "image.asset-missing" }),
      ]),
    );

    const exported = await json(`${server.url}/api/v1/export`, {
      method: "POST",
    });
    expect(exported.response.status).toBe(422);
    expect(exported.body.error.code).toBe("export.check-failed");
  });

  it("builds a structured reload conflict instead of mixing inverses with external content", () => {
    expect(patchReloadConflict("saved", "external")).toEqual({
      status: 409,
      body: {
        error: {
          code: "revision.reload-required",
          message:
            "Project changed while saving. Reload before applying inverses.",
          savedRevision: "saved",
          actualRevision: "external",
        },
      },
    });
    expect(patchReloadConflict("same", "same")).toBeUndefined();
  });

  it("returns atomic copied agent context without source defaults or asset bytes", async () => {
    const root = await fixture();
    server = await startPreviewServer(root, "127.0.0.1", 0);

    const context = await json(
      `${server.url}/api/v1/agent-context/one?elementId=title`,
    );
    expect(context.response.status).toBe(200);
    expect(context.body.kind).toBe("hyperslides.agent-context");
    expect(context.body.selection).toEqual({
      slideId: "one",
      elementId: "title",
    });
    expect(context.body.source.bindingPaths).toContain("elements[0].text");
    const serialized = JSON.stringify(context.body);
    expect(serialized).not.toContain(root);
    expect(serialized).not.toContain("asset bytes");
    expect(serialized).not.toContain("UNUSED_SECRET");
    expect(serialized).not.toContain("variables");
    expect(context.body.assetPolicy.contentsIncluded).toBe(false);
  });
});
