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

Slides contain ordered browser-native elements: `text`, `shape`, and `image`. Geometry is in inches; font sizes are points; array order is z-order.

Optional `animations` records target an element ID and use a nonnegative integer `cue`, a fixed effect (`fade-in`, `fade-up`, `fade-down`, `slide-left`, `slide-right`, or `scale-in`), optional `duration`/`delay`, and a fixed ease. Animations are data only: never insert JavaScript, callbacks, arbitrary selectors, or arbitrary GSAP properties. Same-cue records run sequentially in array order and hold after the cue.

Use `{ "role": "accent" }` for theme role expressions and `{ "variable": "name" }` for bindings at supported presentation leaves. Number-variable bindings are also allowed for animation `duration` and `delay`. Do not bind IDs, cue numbers, effects/eases, slide order/source, layout, element discriminants, shape/image enums, or output multiplicity.

## Compatibility

- V1 projects are read into canonical v2 memory.
- Compatible edits to v1 source files preserve `schemaVersion: 1`.
- Only `hyperslides migrate <directory>` upgrades persisted files to v2.
- Animations, roles, bindings, non-empty variables, or variables-file export require a fully v2 project; otherwise expect `schema.migration-required`.
- Future schema versions fail explicitly.

## Diagnostics and export

Checks operate on resolved, deep-frozen snapshots and cover identity, bounds, overlap, font size, image assets/alt text, and conservative contrast. Export accepts the same resolved snapshot, embeds assets into one HTML file, and reports structural verification data; manual target-browser review is still required.
