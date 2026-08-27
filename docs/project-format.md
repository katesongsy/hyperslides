# Project format v1

A project contains `hyperslides.json`, slide JSON files, assets, and renders. All source objects use `schemaVersion: 1` and reject unknown fields.

## Manifest

The manifest defines a stable deck `id`, display `title`, slide dimensions in inches, default fonts and colors, and the ordered list of slide references. Slide sources and assets are project-relative paths; absolute paths and `..` traversal are rejected.

```json
{
  "schemaVersion": 1,
  "id": "demo",
  "title": "Demo",
  "layout": { "width": 13.333, "height": 7.5 },
  "theme": {
    "fonts": { "heading": "Aptos Display", "body": "Aptos" },
    "colors": { "background": "F4F1EA", "text": "171717", "accent": "6558D3" }
  },
  "slides": [{ "id": "title", "source": "slides/title.json" }]
}
```

## Slides and elements

Each slide has a stable ID, name, optional background, and ordered `elements`. Array order is back-to-front z-order. All elements have `id`, `type`, `x`, `y`, `w`, and `h`; geometry is in inches.

Supported variants:

- `text`: `text` plus optional `style` (`fontFamily`, `fontSize` in points, six-digit `color`, `bold`, `italic`, alignment, margin).
- `shape`: `shape` is `rectangle`, `rounded-rectangle`, `ellipse`, or `line`; optional native `fill` and `line` style.
- `image`: project-relative `src`, `fit` (`contain`, `cover`, or `stretch`), and accessible `alt` text.

Optional common fields include `rotation`, `opacity`, `locked`, `decorative`, and `allowOverlap`. `opacity` is a number from 0 (transparent) to 1 (opaque) and lowers to native PowerPoint text transparency, shape fill/line transparency, line transparency, or picture transparency as applicable. Mark intentionally layered backgrounds decorative or set `allowOverlap` to suppress overlap warnings.

## Diagnostics

Checks return stable records with `code`, `severity`, `message`, and optional file, slide, element, bounds, and fix hint. Initial codes cover duplicate manifest references, duplicate slide-document and element IDs, reference/document ID mismatches, out-of-bounds elements, overlap, small text, missing image assets, and missing alt text. Manifest reference IDs—not malformed document IDs—own source paths and revisions.

## Evolution

`schemaVersion` is mandatory. Future versions require explicit migrations; persisted projects will not inherit PptxGenJS option types or silently reinterpret fields.
