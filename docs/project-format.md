# Project format

Schema v2 is the current authoring format. HyperSlides also reads schema v1 and preserves v1 files on compatible edits; run `hyperslides migrate <directory>` for an explicit v2 upgrade.

## Folder shape

```text
my-deck/
├── hyperslides.json
├── hyperslides.intent.json   optional workflow-only companion
├── slides/
├── assets/
└── renders/
```

`hyperslides.intent.json` stores brief/progress notes only. It is not canonical deck state and does not affect revisions, checks, or export.

## Manifest v2

```json
{
  "schemaVersion": 2,
  "id": "demo",
  "title": "Demo",
  "layout": { "width": 13.333, "height": 7.5 },
  "theme": {
    "fonts": { "heading": "Aptos Display", "body": "Aptos" },
    "colors": {
      "background": "F4F1EA",
      "surface": "FFFFFF",
      "text": "171717",
      "mutedText": "515151",
      "accent": "6558D3"
    }
  },
  "variables": {},
  "slides": [{ "id": "title", "source": "slides/title.json" }]
}
```

Fixed roles are `background`, `surface`, `text`, `mutedText`, `accent` and fonts `heading`, `body`. Paths are project-relative and cannot be absolute or contain `..` segments.

## Variables and expressions

Declarations are typed (`string`, `number`, `boolean`, `color`, `asset`) and require literal defaults. Override files contain exactly:

```json
{ "schemaVersion": 2, "variables": { "headline": "New title" } }
```

Bindings use `{ "variable": "name" }`; theme roles use `{ "role": "accent" }`. Bindings are allowed only at presentation leaves such as text, geometry values, text style, shape fill/line, image source, alt text, and common booleans. IDs, slide order/source, layout, element types, shape enums, image fit, and output multiplicity are never bindable.

## Slide v2

```json
{
  "schemaVersion": 2,
  "id": "title",
  "name": "Title",
  "background": { "color": { "role": "background" } },
  "elements": [
    {
      "id": "headline",
      "type": "text",
      "x": 0.8,
      "y": 1.2,
      "w": 8.8,
      "h": 1.2,
      "text": "A clear point",
      "style": {
        "fontFamily": { "role": "heading" },
        "fontSize": 34,
        "color": { "role": "text" },
        "bold": true
      }
    }
  ]
}
```

Supported elements are browser-native `text`, `shape` (`rectangle`, `rounded-rectangle`, `ellipse`, `line`), and `image` (`contain`, `cover`, `stretch`) with project-relative `.png`, `.jpg`, `.jpeg`, or `.svg` sources. Coordinates and dimensions are inches; font sizes are points; element order is z-order.

Slides may declare strict, ordered animation cues:

```json
"animations": [
  {
    "id": "headline-enter",
    "target": "headline",
    "cue": 0,
    "effect": "fade-up",
    "duration": 0.6,
    "delay": 0.1,
    "ease": "power3.out"
  }
]
```

Effects are `fade-in`, `fade-up`, `fade-down`, `slide-left`, `slide-right`, and `scale-in`. Eases are `none`, `power1.out`, `power2.out`, `power3.out`, and `back.out(1.7)`. `duration` and `delay` accept number-variable bindings; all other animation fields are literals. Animations sharing a cue run sequentially in source order and pause at the cue hold. Arbitrary selectors, GSAP properties, callbacks, and JavaScript are rejected.

## Compatibility and revisions

- Fully v1 and mixed literal projects load, check, and export.
- Compatible edits preserve each file's current source version.
- V2-only animations, roles, bindings, non-empty variables, or variables-file export require a fully v2 project and otherwise return `schema.migration-required`.
- Revisions include semantic content and persisted source versions; explicit migration changes revisions.
- Future schema versions fail explicitly.

## Static schemas

Static artifacts are shipped under `packages/core/schemas`: project/slide v1, project/slide v2, variables v2, and intent v1. Published consumers can import them from `@hyperslides/core/schemas/<file>.schema.json`. Runtime Zod schemas are authoritative; the JSON Schemas are maintained without adding a separate validator dependency.
