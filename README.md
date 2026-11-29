# HyperSlides

**Write structured slides. Edit visually. Present anywhere in a web browser.**

HyperSlides is an agent-friendly, local-first toolkit for decks. A project folder is the source of truth for the CLI, Studio, checks, and HTML export. Export produces one self-contained, offline `.html` file with all styles, scripts, slide markup, and image bytes embedded.

## Quick start

Install the CLI and run it:

```bash
npx @hyperslides/cli init demo-deck --name "Demo Deck"
npx @hyperslides/cli check demo-deck --strict
npx @hyperslides/cli export demo-deck
npx @hyperslides/cli preview demo-deck --no-open
```

Or install it globally, which provides the `hyperslides` command:

```bash
npm install -g @hyperslides/cli
hyperslides init demo-deck --name "Demo Deck"
```

Open `demo-deck/renders/demo-deck.html` directly in a modern browser. Right/Down and Page Down advance animation cues before advancing slides; Left/Up and Page Up rewind cues before slides. Space pauses or resumes the active animation, and Home/End jump to deck bounds. The fullscreen button starts browser presentation mode. Printing creates one slide per page.

`init` creates schema v2 project files plus `hyperslides.intent.json`. The intent file is workflow-only: edits or deletion do not affect project loading, revisions, checks, or HTML export.

### Working on HyperSlides itself

```bash
npm install
npm run build
npm run cli -- init demo-deck --name "Demo Deck"
npm run cli -- check demo-deck --strict
npm run cli -- export demo-deck
npm run cli -- preview demo-deck --no-open
```

The published packages are `@hyperslides/core`, `@hyperslides/html`, and `@hyperslides/cli`; the unscoped `hyperslides` name on npm belongs to an unrelated project. See [release notes](docs/releasing.md) for publication order and smoke-test steps.

## Project model

```text
my-deck/
├── hyperslides.json          deck metadata, theme roles, variables, slide order
├── hyperslides.intent.json   optional workflow intent/progress companion
├── slides/                   one versioned JSON document per slide
├── assets/                   project-relative images
└── renders/                  generated self-contained HTML files
```

Current authoring is schema v2. HyperSlides still reads v1 projects and preserves v1 on compatible writes; only `hyperslides migrate <directory>` upgrades persisted files. Revisions hash canonical content plus the persisted source version, so explicit migration changes revisions while formatting-only edits do not.

Schema v2 adds fixed color roles (`background`, `surface`, `text`, `mutedText`, `accent`), font roles (`heading`, `body`), typed variables, and variable override files:

```bash
npm run cli -- check demo-deck --variables overrides.json
npm run cli -- export demo-deck --variables overrides.json
```

Override files are strict `{ "schemaVersion": 2, "variables": { ... } }` maps. Variables and roles are resolved to a recursively frozen snapshot before checks or HTML export. Variables cannot affect IDs, slide order, structure, discriminants, enums, or output multiplicity.

## Studio and safety

Studio saves revision-checked operations and receives authoritative inverse operations from the server for undo/redo. Advisory preflight is available for agents and UI checks, but ordinary saves are committed through the same compare-and-swap path. Bound fields are read-only in Studio; attempts to overwrite bindings return `binding.read-only` or `schema.migration-required` when a v1 project must be migrated first.

The agent context clipboard contains resolved slide/project data, stable IDs, binding paths, capabilities, and diagnostics. It excludes asset bytes, absolute roots, host URLs, and binary content.

Exports use escaped markup and CSS values, a restrictive Content Security Policy, and inline `data:` image URLs. SVG assets containing active content or external references are rejected. Exported decks require no network or local server.

## Checks and accessibility

Checks cover identity, bounds, overlap, small text, missing assets, missing alt text, and conservative text contrast warnings. Contrast is reported only when the background is statically provable; image/complex/occluded cases still require manual visual review.

Exported slides use semantic regions, expose the current slide state to assistive technology, include accessible controls and image alternatives, and preserve the deck aspect ratio at different viewport sizes.

## Supported and deferred

Supported: text boxes; rectangles, rounded rectangles, ellipses, lines; PNG/JPEG/safe SVG images; strict declarative GSAP entrance animations and cue holds; self-contained offline HTML export powered by the embedded HyperFrames player; keyboard, pointer, touch-swipe, fullscreen, and print presentation controls; local React Studio; strict schemas; explicit migration; single-variant variables-file export.

Deferred: template registry/discovery, interactive branches, conditional runtime, matrix export, deck import/round-trip, charts, tables, groups, arbitrary animation scripts, cloud collaboration, authentication, speaker notes, and automated browser visual-fidelity claims.

## Development and release gates

```bash
npm run format:check
npm run typecheck
npm test
npm run test:pack
npm run audit:production
npm run release:check
```

High or critical production dependency findings block release.

See [project format](docs/project-format.md), [architecture](docs/architecture.md), and [release notes](docs/releasing.md).
