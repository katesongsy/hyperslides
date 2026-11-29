---
name: hyperslides-core
description: >
  Use for authoring or reviewing HyperSlides project JSON, slide elements, themes, assets, geometry,
  z-order, IDs, browser lowering, typed operations, revision conflicts, and diagnostics. Read before
  changing hyperslides.json or files under slides/, and when fixing check or export failures.
license: Apache-2.0
---

# HyperSlides core

The versioned JSON project is canonical. Do not introduce a Studio-only model, browser-specific options in persisted source, or an editing path based on generated HTML.

Read [the project format](references/project-format.md) before editing source.

## Authoring contract

- `hyperslides.json` owns deck metadata, dimensions, theme defaults, and ordered slide references.
- Each referenced file owns one slide. Its `id` must match the manifest reference ID.
- Geometry uses inches. Font sizes use points.
- Element array order is back-to-front z-order.
- Colors are six hexadecimal digits without `#`.
- Asset and slide paths are project-relative and must not contain absolute paths or `..` traversal.
- Unknown fields and unknown element types are errors. New source should be schema v2; v1 is read and preserved on compatible writes until explicit migration.

## Supported browser lowering

| Source element             | Exported result                       |
| -------------------------- | ------------------------------------- |
| `text`                     | Selectable, semantic HTML text        |
| `shape: rectangle`         | CSS rectangle                         |
| `shape: rounded-rectangle` | CSS rounded rectangle                 |
| `shape: ellipse`           | CSS ellipse                           |
| `shape: line`              | Inline SVG line                       |
| `image`                    | Embedded PNG, JPEG, or safe SVG image |

Never silently replace unsupported content with a full-slide bitmap. Ask to simplify the design or report the unsupported requirement.

## Safe editing

- Preserve IDs during content, style, and geometry changes.
- Keep every element within the manifest layout bounds.
- Use `allowOverlap: true` only for intentional layering. Mark purely visual layers `decorative: true`.
- Give meaningful images `alt`; mark decorative images explicitly.
- Keep text at 12pt or larger unless the user knowingly accepts the warning.
- Prefer v2 theme roles and declared variables over repeated inline overrides when the choice is deck-wide.
- When Studio and another process may edit the same slide, use the preview API's typed operations and expected revision. On conflict, reload rather than overwriting.

## Animation cues

Schema v2 slides may include strict `animations` records targeting element IDs. Use only the documented effect/ease enums; `duration` and `delay` may use number bindings. Cue numbers define deterministic keyboard hold points. Never place selectors, callbacks, arbitrary GSAP properties, or JavaScript in project JSON.

## Validation

Run the CLI checker after changing source. Errors include malformed schema, identity mismatches, duplicate IDs, out-of-bounds elements, and missing assets. Warnings include unintended overlap, small text, missing image alt text, and conservative statically provable contrast failures.

Export additionally validates output extension and asset containment, rejects active/external SVG content, embeds all image bytes, and reports output byte and image counts. Automated checks prove structural and security contracts, not pixel fidelity in every browser.
