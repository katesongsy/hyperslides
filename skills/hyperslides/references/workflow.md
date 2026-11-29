# HyperSlides workflow

## New deck

1. Capture audience, purpose, delivery context, aspect ratio, and desired outcome.
2. Outline one message per slide before styling.
3. Scaffold with `hyperslides init`. New projects are schema v2 and include a workflow-only `hyperslides.intent.json`.
4. Read `hyperslides.json`, intent notes if useful, and the generated slide files.
5. Edit source JSON with `/hyperslides-core` and visual design with `/hyperslides-design`.
6. Run `hyperslides check --strict` during structural iteration.
7. Open `hyperslides preview` for Studio review, undo/redo-capable visual edits, and agent context copy.
8. Export one self-contained file with `hyperslides export`; use `--variables <file>` for a single variables override file.
9. For release-quality delivery, disconnect networking and open the file directly in current target browsers. Inspect navigation, fullscreen, wrapping, fonts, contrast, image rendering, responsive fitting, and printing.

## Existing project

1. Read the manifest and every involved slide reference before editing.
2. Preserve source order, IDs, units, theme roles, and variables unless the user requests structural change.
3. V1 projects can be read and compatible writes preserve v1. Run `hyperslides migrate <directory>` only when an explicit v2 upgrade is needed.
4. Use advisory preflight or Studio binding paths before changing bound fields; bound leaves are read-only through operations.
5. Run checks and review warnings; conservative contrast warnings do not replace manual visual review.
6. Re-export only after source passes.

## Stop and clarify when

- The user expects arbitrary generated-deck import or round-trip editing of HTML.
- The requested design requires deferred charts, tables, groups, arbitrary animation scripts, template registry, interactive branches, conditionals, or matrix export.
- Brand fonts or assets are required but unavailable.
- The requested density cannot fit legibly in the chosen aspect ratio.
