# Project format v2

## Folder shape

```text
my-deck/
├── hyperslides.json
├── hyperslides.intent.json
├── slides/
├── assets/
└── renders/
```

`hyperslides.intent.json` is a strict workflow companion for brief/progress notes. It is optional for runtime purposes and must not be treated as canonical project state.

## Manifest

Schema v2 manifests require `schemaVersion`, `id`, `title`, `layout`, `theme`, `variables`, and `slides`. Theme roles are fixed:

- colors: `background`, `surface`, `text`, `mutedText`, `accent`
- fonts: `heading`, `body`

Variables are declared with type `string`, `number`, `boolean`, `color`, or `asset`, each with a literal default. Override files are strict `{ "schemaVersion": 2, "variables": { ... } }` maps.

## Slides and expressions

Slides contain ordered native elements: `text`, `shape`, and `image`. Geometry is in PowerPoint inches; font sizes are points; array order is z-order.

Use `{ "role": "accent" }` for theme role expressions and `{ "variable": "name" }` for bindings at supported presentation leaves. Do not bind IDs, slide order/source, layout, element discriminants, shape/image enums, or output multiplicity.

## Compatibility

- V1 projects are read into canonical v2 memory.
- Compatible edits to v1 source files preserve `schemaVersion: 1`.
- Only `hyperslides migrate <directory>` upgrades persisted files to v2.
- Roles, bindings, non-empty variables, or variables-file export require a fully v2 project; otherwise expect `schema.migration-required`.
- Future schema versions fail explicitly.

## Diagnostics and export

Checks operate on resolved, deep-frozen snapshots and cover identity, bounds, overlap, font size, image assets/alt text, and conservative contrast. Export accepts the same resolved snapshot and verifies OOXML structure and native object counts; manual PowerPoint review is still required.
