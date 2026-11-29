#!/usr/bin/env node
import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const node = process.execPath;

async function run(command, args, options = {}) {
  const printable = `${command} ${args.join(" ")}`;
  try {
    const result = await execFile(command, args, {
      cwd: root,
      maxBuffer: 1024 * 1024 * 20,
      ...options,
    });
    if (result.stdout.trim()) process.stdout.write(result.stdout);
    if (result.stderr.trim()) process.stderr.write(result.stderr);
    return result;
  } catch (error) {
    error.message = `${printable}\n${error.message}`;
    throw error;
  }
}

function parsePack(stdout) {
  const start = stdout.indexOf("[");
  const end = stdout.lastIndexOf("]");
  if (start < 0 || end <= start)
    throw new Error(`Unexpected npm pack output: ${stdout}`);
  const parsed = JSON.parse(stdout.slice(start, end + 1));
  if (!Array.isArray(parsed) || parsed.length !== 1)
    throw new Error(`Unexpected npm pack output: ${stdout}`);
  return parsed[0];
}

function assertContents(pack, required, forbidden) {
  const files = new Set(pack.files.map((file) => file.path));
  for (const file of required)
    if (!files.has(file))
      throw new Error(`${pack.name} tarball missing required file ${file}`);
  for (const file of pack.files) {
    if (
      forbidden.some(
        (pattern) => file.path === pattern || file.path.includes(pattern),
      )
    )
      throw new Error(
        `${pack.name} tarball contains forbidden file ${file.path}`,
      );
  }
}

function decodePointerToken(value) {
  return value.replace(/~1/g, "/").replace(/~0/g, "~");
}

function lookupJsonPointer(document, pointer) {
  if (!pointer.startsWith("#")) return undefined;
  const path = pointer.slice(1);
  if (path === "") return document;
  if (!path.startsWith("/")) return undefined;
  return path
    .slice(1)
    .split("/")
    .map(decodePointerToken)
    .reduce((current, segment) => current?.[segment], document);
}

function collectLocalReferences(value) {
  if (Array.isArray(value)) return value.flatMap(collectLocalReferences);
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, nested]) =>
    key === "$ref" && typeof nested === "string"
      ? [nested]
      : collectLocalReferences(nested),
  );
}

function assertSchemaReferences(schema, label) {
  for (const ref of collectLocalReferences(schema))
    if (lookupJsonPointer(schema, ref) === undefined)
      throw new Error(`${label} has unresolved JSON Pointer ${ref}`);
}

function embeddedCompositions(html) {
  const startMarker = "const compositions=";
  const endMarker = ";const player=document";
  const start = html.lastIndexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  if (start < 0 || end < 0)
    throw new Error("generated HTML did not embed compositions");
  return JSON.parse(html.slice(start + startMarker.length, end));
}

async function assertHtmlContainsText(file, text) {
  const html = await readFile(file, "utf8");
  if (!html.includes(text))
    throw new Error(`${file} did not contain ${text} in generated HTML`);
  const markup = html.replace(
    /<script>[\s\S]*?<\/script>/gi,
    "<script></script>",
  );
  if (/<(?:link|script)\b[^>]+(?:src|href)=/i.test(markup))
    throw new Error(`${file} referenced an external script or stylesheet`);
  if (
    !html.includes("<hyperframes-player") ||
    !html.includes("gsap.timeline({paused:true})")
  )
    throw new Error(`${file} did not embed the HyperFrames GSAP runtime`);
  if (!html.includes("player.iframeElement.srcdoc=compositions[current].html"))
    throw new Error(`${file} did not bypass the player's CDN srcdoc injector`);
  if (html.includes('player.setAttribute("srcdoc",compositions[current].html)'))
    throw new Error(`${file} still invokes the player's CDN srcdoc injector`);
  for (const composition of embeddedCompositions(html)) {
    if (!/__hyperframes\s*=/.test(composition.html))
      throw new Error(`${file} composition did not inline the core runtime`);
    const compositionMarkup = composition.html.replace(
      /<script>[\s\S]*?<\/script>/gi,
      "<script></script>",
    );
    if (/<(?:link|script)\b[^>]+(?:src|href)=/i.test(compositionMarkup))
      throw new Error(`${file} composition references an external resource`);
  }
}

async function runCli(bin, args, cwd) {
  return run(bin, args, { cwd });
}

async function requireNonempty(file) {
  const info = await stat(file);
  if (!info.isFile() || info.size <= 1024)
    throw new Error(`Expected non-empty HTML output at ${file}`);
}

async function main() {
  const temp = await mkdtemp(join(tmpdir(), "hyperslides-pack-"));
  try {
    await run(npm, ["run", "build"]);
    const packs = [];
    for (const workspace of [
      "@hyperslides/core",
      "@hyperslides/html",
      "@hyperslides/cli",
    ]) {
      const { stdout } = await run(npm, [
        "pack",
        "-w",
        workspace,
        "--json",
        "--pack-destination",
        temp,
      ]);
      packs.push(parsePack(stdout));
    }

    const corePack = packs.find((pack) => pack.name === "@hyperslides/core");
    const htmlPack = packs.find((pack) => pack.name === "@hyperslides/html");
    const cliPack = packs.find((pack) => pack.name === "@hyperslides/cli");
    if (!corePack || !htmlPack || !cliPack)
      throw new Error("Did not pack all expected workspaces");

    assertContents(
      corePack,
      [
        "dist/index.js",
        "dist/node.js",
        "schemas/project-v1.schema.json",
        "schemas/project-v2.schema.json",
        "schemas/slide-v1.schema.json",
        "schemas/slide-v2.schema.json",
        "schemas/variables-v2.schema.json",
        "schemas/intent-v1.schema.json",
        "README.md",
        "LICENSE",
      ],
      ["src/", ".tsbuildinfo", ".map", ".test.", "tsconfig.json"],
    );
    assertContents(
      htmlPack,
      ["dist/index.js", "README.md", "LICENSE"],
      ["src/", ".tsbuildinfo", ".map", ".test.", "tsconfig.json"],
    );
    assertContents(
      cliPack,
      [
        "dist/bin.js",
        "dist/studio/index.html",
        "templates/starter/hyperslides.json",
        "templates/starter/hyperslides.intent.json",
        "README.md",
        "LICENSE",
      ],
      ["src/", ".tsbuildinfo", ".map", ".test.", "tsconfig.json"],
    );

    const consumer = join(temp, "consumer");
    await writeFile(
      join(temp, "consumer-package.json"),
      JSON.stringify({ type: "module", private: true }, null, 2),
    );
    await run(npm, ["init", "-y"], { cwd: temp });
    await rm(join(temp, "package.json"), { force: true });
    await import("node:fs/promises").then(({ mkdir, rename }) =>
      mkdir(consumer).then(() =>
        rename(
          join(temp, "consumer-package.json"),
          join(consumer, "package.json"),
        ),
      ),
    );

    const tarballs = packs.map((pack) => resolve(temp, pack.filename));
    await run(npm, ["install", "--ignore-scripts", ...tarballs], {
      cwd: consumer,
    });

    const shippedSchemaFiles = [
      "project-v1.schema.json",
      "slide-v1.schema.json",
      "project-v2.schema.json",
      "slide-v2.schema.json",
      "variables-v2.schema.json",
      "intent-v1.schema.json",
    ];
    for (const file of shippedSchemaFiles) {
      const schema = JSON.parse(
        await readFile(
          join(consumer, "node_modules/@hyperslides/core/schemas", file),
          "utf8",
        ),
      );
      assertSchemaReferences(schema, `@hyperslides/core/schemas/${file}`);
    }
    await run(
      node,
      [
        "--input-type=module",
        "-e",
        `const files = ${JSON.stringify(shippedSchemaFiles)};\nfor (const file of files) {\n  const schema = await import(\`@hyperslides/core/schemas/\${file}\`, { with: { type: 'json' } });\n  if (!schema.default?.$id?.includes(file)) throw new Error(\`schema import failed for \${file}\`);\n}`,
      ],
      { cwd: consumer },
    );

    const bin = join(
      consumer,
      "node_modules",
      ".bin",
      process.platform === "win32" ? "hyperslides.cmd" : "hyperslides",
    );
    await runCli(bin, ["--version"], consumer);

    const project = join(consumer, "demo");
    const init = await runCli(
      bin,
      ["init", project, "--name", "Pack Smoke", "--json"],
      consumer,
    );
    const initEnvelope = JSON.parse(init.stdout);
    if (initEnvelope.data.intent !== "hyperslides.intent.json")
      throw new Error("init JSON did not report intent file");
    await runCli(bin, ["check", project, "--strict", "--json"], consumer);
    const defaultHtml = join(project, "renders", "pack-smoke.html");
    await runCli(bin, ["export", project, "--json"], consumer);
    await requireNonempty(defaultHtml);
    await assertHtmlContainsText(
      defaultHtml,
      "A presentation that stays editable",
    );

    const manifestPath = join(project, "hyperslides.json");
    const slidePath = join(project, "slides", "title.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.variables = {
      headline: { type: "string", default: "Pack Smoke" },
    };
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const slide = JSON.parse(await readFile(slidePath, "utf8"));
    slide.elements = slide.elements.map((element) =>
      element.id === "headline"
        ? { ...element, text: { variable: "headline" } }
        : element,
    );
    await writeFile(slidePath, `${JSON.stringify(slide, null, 2)}\n`);
    const variablesFile = join(project, "variables.json");
    await writeFile(
      variablesFile,
      `${JSON.stringify({ schemaVersion: 2, variables: { headline: "Override Smoke" } }, null, 2)}\n`,
    );
    const overrideHtml = join(project, "renders", "override.html");
    await runCli(
      bin,
      [
        "export",
        project,
        "--variables",
        variablesFile,
        "-o",
        overrideHtml,
        "--json",
      ],
      consumer,
    );
    await requireNonempty(overrideHtml);
    await assertHtmlContainsText(overrideHtml, "Override Smoke");

    await run(
      node,
      [
        "--input-type=module",
        "-e",
        `import { readFile, rm, writeFile } from 'node:fs/promises';\nimport { join } from 'node:path';\nimport { loadProject } from '@hyperslides/core/node';\nconst root = process.argv[1];\nconst before = await loadProject(root);\nawait writeFile(join(root, 'hyperslides.intent.json'), JSON.stringify({edited:true}));\nconst edited = await loadProject(root);\nawait rm(join(root, 'hyperslides.intent.json'));\nconst removed = await loadProject(root);\nif (before.revision !== edited.revision || before.revision !== removed.revision) throw new Error('intent affected revision');`,
        project,
      ],
      { cwd: consumer },
    );

    const v1 = join(consumer, "v1-deck");
    await import("node:fs/promises").then(async ({ mkdir }) => {
      await mkdir(join(v1, "slides"), { recursive: true });
    });
    await writeFile(
      join(v1, "hyperslides.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "v1-deck",
        title: "V1 Deck",
        layout: { width: 10, height: 5.625 },
        theme: {
          fonts: { heading: "Aptos", body: "Aptos" },
          colors: { background: "FFFFFF", text: "111111", accent: "6655DD" },
        },
        slides: [{ id: "one", source: "slides/one.json" }],
      }),
    );
    await writeFile(
      join(v1, "slides", "one.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "one",
        name: "One",
        elements: [
          { id: "title", type: "text", x: 1, y: 1, w: 4, h: 1, text: "V1" },
        ],
      }),
    );
    const migration = await runCli(bin, ["migrate", v1, "--json"], consumer);
    const migrationEnvelope = JSON.parse(migration.stdout);
    if (
      !migrationEnvelope.data.changed ||
      migrationEnvelope.data.schemaVersion !== 2
    )
      throw new Error("v1 migration smoke failed");

    console.log("pack smoke passed");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

await main();
