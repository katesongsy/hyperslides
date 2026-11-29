import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProgram } from "./program.js";

async function v1Fixture() {
  const root = await mkdtemp(join(tmpdir(), "hyperslides-cli-"));
  await mkdir(join(root, "slides"));
  await writeFile(
    join(root, "hyperslides.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "deck",
      title: "Deck",
      layout: { width: 13.333, height: 7.5 },
      theme: {
        fonts: { heading: "Aptos Display", body: "Aptos" },
        colors: { background: "FFFFFF", text: "111111", accent: "6558D3" },
      },
      slides: [{ id: "one", source: "slides/one.json" }],
    }),
  );
  await writeFile(
    join(root, "slides/one.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "one",
      name: "One",
      background: { color: "FFFFFF" },
      elements: [],
    }),
  );
  return root;
}

describe("CLI program milestone 2 commands", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

  afterEach(() => {
    log.mockClear();
    error.mockClear();
    process.exitCode = undefined;
  });

  it("reports explicit migrate results in a stable JSON envelope", async () => {
    const root = await v1Fixture();
    await createProgram().parseAsync([
      "node",
      "hyperslides",
      "migrate",
      root,
      "--json",
    ]);
    const output = JSON.parse(String(log.mock.calls[0]![0]));
    expect(output.ok).toBe(true);
    expect(output.command).toBe("migrate");
    expect(output.data.changed).toBe(true);
    expect(output.data.files).toContain("hyperslides.json");
    expect(
      JSON.parse(await readFile(join(root, "hyperslides.json"), "utf8"))
        .schemaVersion,
    ).toBe(2);
  });

  it("checks one variables override file without changing output multiplicity", async () => {
    const root = await v1Fixture();
    await createProgram().parseAsync(["node", "hyperslides", "migrate", root]);
    const manifest = JSON.parse(
      await readFile(join(root, "hyperslides.json"), "utf8"),
    );
    manifest.variables = { flag: { type: "boolean", default: false } };
    await writeFile(join(root, "hyperslides.json"), JSON.stringify(manifest));
    const variables = join(root, "variables.json");
    await writeFile(
      variables,
      JSON.stringify({ schemaVersion: 2, variables: { flag: true } }),
    );
    log.mockClear();
    await createProgram().parseAsync([
      "node",
      "hyperslides",
      "check",
      root,
      "--variables",
      variables,
      "--json",
    ]);
    const output = JSON.parse(String(log.mock.calls[0]![0]));
    expect(output.ok).toBe(true);
    expect(output.data).toEqual({ errors: 0, warnings: 0 });
  });

  it("exports HTML by default and requires overwrite for an existing output", async () => {
    const root = await v1Fixture();
    await createProgram().parseAsync([
      "node",
      "hyperslides",
      "export",
      root,
      "--json",
    ]);
    const first = JSON.parse(String(log.mock.calls[0]![0]));
    const outputFile = join(root, "renders", "deck.html");
    expect(first.ok).toBe(true);
    expect(first.data.outputFile).toBe(outputFile);
    expect(await readFile(outputFile, "utf8")).toMatch(/^<!doctype html>/);

    log.mockClear();
    await createProgram().parseAsync([
      "node",
      "hyperslides",
      "export",
      root,
      "--json",
    ]);
    const existing = JSON.parse(String(log.mock.calls[0]![0]));
    expect(existing.ok).toBe(false);
    expect(existing.error.code).toBe("export.output-exists");

    process.exitCode = undefined;
    log.mockClear();
    await createProgram().parseAsync([
      "node",
      "hyperslides",
      "export",
      root,
      "--overwrite",
      "--json",
    ]);
    expect(JSON.parse(String(log.mock.calls[0]![0])).ok).toBe(true);
  });

  it("rejects a non-HTML export output path", async () => {
    const root = await v1Fixture();
    await createProgram().parseAsync([
      "node",
      "hyperslides",
      "export",
      root,
      "--output",
      join(root, "deck.pdf"),
      "--json",
    ]);
    const output = JSON.parse(String(log.mock.calls[0]![0]));
    expect(output.ok).toBe(false);
    expect(output.error.code).toBe("export.invalid-output-extension");
  });
});
