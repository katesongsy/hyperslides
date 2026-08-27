# HyperSlides

**Write structured slides. Edit visually. Export native PowerPoint.**

HyperSlides is an agent-friendly, local-first toolkit for decks. A normal project folder is the source of truth: the CLI, browser Studio, checker, and PPTX exporter all read and write the same versioned JSON. Text and shapes export as native PowerPoint objects rather than a full-slide screenshot.

## Quick start

```bash
npm install
npm run build
npm run cli -- init demo-deck --name "Demo Deck"
npm run cli -- preview demo-deck --no-open
```

Then open the printed Studio URL. You can also use the non-interactive loop:

```bash
npm run cli -- check demo-deck
npm run cli -- export demo-deck
# demo-deck/renders/demo-deck.pptx
```

The CLI package is not published yet. `npm pack --workspace hyperslides` creates a local tarball that includes the built Studio, but its internal workspace dependencies must also be published or otherwise resolved before a standalone install. Inside this repository, use the `npm run cli -- …` commands above.

Every automation command supports deterministic source files; `init`, `check`, and `export` also support `--json`. `check --strict` treats warnings as failures. `export` refuses schema, bounds, or missing-asset errors and requires `--overwrite` for an existing destination.

## AI agent skills

HyperSlides ships a local Agent Skills package under [`skills/`](skills/README.md). It includes the `/hyperslides` entry router plus core, CLI, and presentation-design skills. The `skills/` directory is the single source of truth; no `.claude/skills` or `.agents/skills` mirrors are maintained.

Inspect the package without installing it:

```bash
npx --yes skills add . --list
```

Install interactively from this checkout:

```bash
npx --yes skills add .
```

Install all four skills non-interactively:

```bash
npx --yes skills add . --skill '*' --yes
```

Agent Skills distribution is independent from npm publication of the HyperSlides CLI. After this repository is public, replace `.` with its GitHub slug:

```bash
npx skills add <owner>/<repo>
```

## Project model

```text
my-deck/
├── hyperslides.json     deck metadata, theme, layout, slide order
├── slides/              one versioned JSON document per slide
├── assets/              project-relative images
└── renders/             generated PPTX files
```

Coordinates and dimensions are PowerPoint inches. Font sizes are points. Element array order is z-order. IDs are stable and colors are normalized six-digit hex strings. See [the project format](docs/project-format.md).

## Studio and shared-source safety

Studio saves runtime-validated operations (bounds, text, style, add/remove/reorder), not an unrelated canvas document. Saves are serialized in the Studio and in the local project store. Each save includes a content-derived revision; stale or concurrent writes are rejected and Studio reloads the current source after a conflict. Writes use collision-proof temporary files, re-check the revision immediately before replacement, verify the target remains project-local, and atomically rename.

The browser canvas is an editing preview. PowerPoint remains the final authority for font metrics, line wrapping, and rendering.

## Supported in the MVP

- Native editable text boxes
- Native rectangles, rounded rectangles, ellipses, and lines
- PNG, JPEG, and SVG image objects
- Bounds, ID, overlap, minimum-font, alt-text, and asset checks
- OOXML ZIP, XML, relationship, slide-count, and exact per-slide native text/shape/image object verification
- Local React Studio with slide rail, canvas, inspector, drag/resize, and check/export actions

## Non-goals

The first release does not import or round-trip arbitrary existing PPTX files. It also excludes charts, tables, groups, animations, slide masters, cloud rendering, authentication, collaboration, AI generation, and a template registry. PowerPoint edits the exported file, but that binary is not imported back into canonical JSON.

## Development

```bash
npm run typecheck
npm test
npm run build
npm run format:check
```

LibreOffice rendering is optional and not required for core validation. No Microsoft PowerPoint fidelity check has been run in this repository; perform one before a release-quality claim.

See [architecture](docs/architecture.md) for package boundaries and fidelity constraints.
