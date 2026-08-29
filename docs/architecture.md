# Architecture

HyperSlides preserves the invariant that **the project folder is the source**. The CLI, Studio, checker, and PPTX exporter share versioned JSON and native editable output.

## Package boundaries

```text
@hyperslides/core  → schemas, migrations, resolver, operations, diagnostics, Node store
@hyperslides/pptx  → resolved-snapshot to PPTX adapter and OOXML verification
hyperslides CLI    → init/check/migrate/export and local preview API
Studio             → React client consuming the preview API
```

`core` owns persisted semantics and never imports PptxGenJS. `pptx` accepts only resolved snapshots. Studio renders resolved literals while canonical expressions and bindings remain server-side.

## Canonical, source, and resolved state

Readers dispatch by own `schemaVersion`. V1 documents normalize to canonical v2 in memory, but writes to v1 files serialize back to v1 when representable. Only `hyperslides migrate` upgrades persisted files.

Project and slide revisions hash canonical semantic content plus the persisted source version map. Formatting-only edits are invisible to revisions; explicit v1→v2 migration changes revisions and invalidates stale clients.

Resolution applies theme roles, defaults, bindings, and one optional variables override file. The complete resolved snapshot is deep-frozen and is the only input to checks and PPTX export.

## Transactions, history, and preflight

Studio sends batches of validated operations with the source revision it loaded. The server prepares the authoritative write, rejects stale revisions, protects bound leaves, returns inverse operations, and persists through a per-project write queue with symlink/path checks and temporary-file replacement.

Undo/redo reuses the same compare-and-swap PATCH path. On conflict or save failure Studio reloads current source and clears history instead of rebasing. The `/api/v1/slides/:id/preflight` endpoint is advisory and performs no write.

## Intent and agent context

`hyperslides.intent.json` is a strict v1 workflow companion for brief/progress notes. It is not part of canonical loading, revisions, checks, Studio transactions, or PPTX generation.

The agent context clipboard exports resolved slide data, stable IDs, revisions/source versions, binding paths, capabilities, and diagnostics without absolute project roots, asset bytes, or host URLs.

## Fidelity and accessibility boundaries

Every supported element has explicit native PowerPoint lowering. Export verification proves package integrity and native-object counts, not exact visual fidelity. Microsoft PowerPoint manual review remains required before release claims.

Contrast warnings are deliberately conservative: only opaque, unambiguous text/background cases are checked. Complex backgrounds, images, rotations, rounded masks, transparency, and occlusions require manual visual review.
