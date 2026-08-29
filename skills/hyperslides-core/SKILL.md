---
name: hyperslides-core
description: >
  Use for authoring or reviewing HyperSlides project JSON, slide elements, themes, assets, geometry,
  z-order, IDs, editability guarantees, typed operations, revision conflicts, and diagnostics. Read
  before changing hyperslides.json or files under slides/, and when fixing check or export failures.
license: Apache-2.0
---

# HyperSlides core

The versioned JSON project is canonical. Do not introduce a Studio-only model, PptxGenJS options in persisted source, or a binary-PPTX editing path.

Read [the project format](references/project-format.md) before editing source.

## Authoring contract

- `hyperslides.json` owns deck metadata, dimensions, theme defaults, and ordered slide references.
- Each referenced file owns one slide. Its `id` must match the manifest reference ID.
- Geometry uses PowerPoint inches. Font sizes use points.
- Element array order is back-to-front z-order.
- Colors are six hexadecimal digits without `#`.
- Asset and slide paths are project-relative and must not contain absolute paths or `..` traversal.
- Unknown fields and unknown element types are errors. New source should be schema v2; v1 is read and preserved on compatible writes until explicit migration.

## Supported native lowering

| Source element             | PowerPoint result                |
| -------------------------- | -------------------------------- |
| `text`                     | Editable native text box         |
| `shape: rectangle`         | Native rectangle                 |
| `shape: rounded-rectangle` | Native rounded rectangle         |
| `shape: ellipse`           | Native ellipse                   |
| `shape: line`              | Native line                      |
| `image`                    | PNG, JPEG, or SVG picture object |

Never silently replace unsupported content with a full-slide bitmap. Ask to simplify the design or report the unsupported requirement.

## Safe editing

- Preserve IDs during content, style, and geometry changes.
- Keep every element within the manifest layout bounds.
- Use `allowOverlap: true` only for intentional layering. Mark purely visual layers `decorative: true`.
- Give meaningful images `alt`; mark decorative images explicitly.
- Keep text at 12pt or larger unless the user knowingly accepts the warning.
- Prefer v2 theme roles and declared variables over repeated inline overrides when the choice is deck-wide.
- When Studio and another process may edit the same slide, use the preview API's typed operations and expected revision. On conflict, reload rather than overwriting.

## Validation

Run the CLI checker after changing source. Errors include malformed schema, identity mismatches, duplicate IDs, out-of-bounds elements, and missing assets. Warnings include unintended overlap, small text, missing image alt text, and conservative statically provable contrast failures.

Export performs an additional OOXML pass: required ZIP parts, XML syntax, internal relationships, slide count, and exact per-slide native text, shape, and image object counts. This proves structure and editability signals, not pixel fidelity.
