# Architecture

HyperSlides preserves the invariant that **the project folder is the source**. The CLI, Studio, checker, and HTML exporter share versioned JSON; generated HTML is a portable presentation artifact, not canonical state.

## Package boundaries

```text
@hyperslides/core  → schemas, migrations, resolver, operations, diagnostics, Node store
@hyperslides/html  → resolved-snapshot to self-contained HTML adapter
hyperslides CLI    → init/check/migrate/export and local preview API
Studio             → React client consuming the preview API
```

`core` owns persisted semantics and has no browser-export concerns. `html` accepts only resolved snapshots, safely embeds project images, and writes one offline file. Studio renders resolved literals while canonical expressions and bindings remain server-side.

## Canonical, source, and resolved state

Readers dispatch by their own `schemaVersion`. V1 documents normalize to canonical v2 in memory, but writes to v1 files serialize back to v1 when representable. Only `hyperslides migrate` upgrades persisted files.

Project and slide revisions hash canonical semantic content plus the persisted source version map. Formatting-only edits are invisible to revisions; explicit v1→v2 migration changes revisions and invalidates stale clients.

Resolution applies theme roles, defaults, bindings, and one optional variables override file. The complete resolved snapshot is deep-frozen and is the only input to checks and HTML export.

## HTML export boundary

The adapter lowers each supported resolved element to escaped HTML/CSS at fixed slide coordinates and embeds image bytes as `data:` URLs. Animated decks inline pinned GSAP and `@hyperframes/player` browser bundles, then load each slide as a same-origin `srcdoc` composition with a single paused timeline registered in `window.__timelines`. A small outer controller advances or rewinds deterministic cue holds and owns slide navigation; static decks retain the smaller dependency-free controller. Print styles always emit static slides, one per page.

The exported document has a restrictive Content Security Policy and no presentation-time network references. Animation JSON is compiled only to fixed preset calls; authored selectors, properties, callbacks, and JavaScript are never evaluated. PNG and JPEG bytes are embedded directly. SVG files with active content or external references are rejected before export. Writes use a temporary sibling file and atomic rename so a failed export does not replace a previous artifact.

## Transactions, history, and preflight

Studio sends batches of validated operations with the source revision it loaded. The server prepares the authoritative write, rejects stale revisions, protects bound leaves, returns inverse operations, and persists through a per-project write queue with symlink/path checks and temporary-file replacement.

Undo/redo reuses the same compare-and-swap PATCH path. On conflict or save failure Studio reloads current source and clears history instead of rebasing. The `/api/v1/slides/:id/preflight` endpoint is advisory and performs no write.

## Intent and agent context

`hyperslides.intent.json` is a strict v1 workflow companion for brief/progress notes. It is not part of canonical loading, revisions, checks, Studio transactions, or HTML generation.

The agent context clipboard exports resolved slide data, stable IDs, revisions/source versions, binding paths, capabilities, and diagnostics without absolute project roots, asset bytes, or host URLs.

## Fidelity and accessibility boundaries

Every supported element has explicit browser lowering. Automated tests prove structural output, self-containment, escaping, asset embedding, and navigation contracts, not pixel-identical rendering in every browser. Manual review in current target browsers remains required for release claims.

Contrast warnings are deliberately conservative: only opaque, unambiguous text/background cases are checked. Complex backgrounds, images, rotations, rounded masks, transparency, and occlusions require manual visual review.
