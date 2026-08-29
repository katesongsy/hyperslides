# HyperSlides

**Write structured slides. Edit visually. Export native PowerPoint.**

HyperSlides is an agent-friendly, local-first toolkit for decks. A project folder is the source of truth for the CLI, Studio, checks, and PPTX export. Text, shapes, and images export as native PowerPoint objects.

## Quick start

```bash
npm install
npm run build
npm run cli -- init demo-deck --name "Demo Deck"
npm run cli -- check demo-deck --strict
npm run cli -- export demo-deck
npm run cli -- preview demo-deck --no-open
```

`init` creates schema v2 project files plus `hyperslides.intent.json`. The intent file is workflow-only: edits or deletion do not affect project loading, revisions, checks, or PPTX export.

The CLI package is not published yet. Use checkout commands or `npm run test:pack` until exact-version registry smoke testing succeeds.

## Project model

```text
my-deck/
├── hyperslides.json          deck metadata, theme roles, variables, slide order
├── hyperslides.intent.json   optional workflow intent/progress companion
├── slides/                   one versioned JSON document per slide
├── assets/                   project-relative images
└── renders/                  generated PPTX files
```

Current authoring is schema v2. HyperSlides still reads v1 projects and preserves v1 on compatible writes; only `hyperslides migrate <directory>` upgrades persisted files. Revisions hash canonical content plus the persisted source version, so explicit migration changes revisions while formatting-only edits do not.

Schema v2 adds fixed color roles (`background`, `surface`, `text`, `mutedText`, `accent`), font roles (`heading`, `body`), typed variables, and variable override files:

```bash
npm run cli -- check demo-deck --variables overrides.json
npm run cli -- export demo-deck --variables overrides.json
```

Override files are strict `{ "schemaVersion": 2, "variables": { ... } }` maps. Variables and roles are resolved to a recursively frozen snapshot before checks or PPTX export. Variables cannot affect IDs, slide order, structure, discriminants, enums, or output multiplicity.

## Studio and safety

Studio saves revision-checked operations and receives authoritative inverse operations from the server for undo/redo. Advisory preflight is available for agents and UI checks, but ordinary saves are committed through the same compare-and-swap path. Bound fields are read-only in Studio; attempts to overwrite bindings return `binding.read-only` or `schema.migration-required` when a v1 project must be migrated first.

The agent context clipboard contains resolved slide/project data, stable IDs, binding paths, capabilities, and diagnostics. It excludes asset bytes, absolute roots, host URLs, and binary content.

## Checks and accessibility

Checks cover identity, bounds, overlap, small text, missing assets, missing alt text, and conservative text contrast warnings. Contrast is reported only when the background is statically provable; image/complex/occluded cases still require manual visual review.

## Supported and deferred

Supported: native text boxes; rectangles, rounded rectangles, ellipses, lines; PNG/JPEG/SVG images; local React Studio; strict schemas; explicit migration; single-variant variables-file export; native OOXML verification.

Deferred: template registry/discovery, interactive fragments/branches, conditional runtime, matrix export, PPTX import/binary round-trip, charts, tables, groups, animations, masters, cloud collaboration, authentication, and automated PowerPoint visual fidelity claims.

## Development and release gates

```bash
npm run format:check
npm run typecheck
npm test
npm run test:pack
npm run audit:production
npm run release:check
```

`release:check` is expected to fail while the known upstream PptxGenJS/image-size production audit finding remains unresolved; do not claim a clean release gate until `npm run audit:production` passes.

See [project format](docs/project-format.md), [architecture](docs/architecture.md), and [release notes](docs/releasing.md).
