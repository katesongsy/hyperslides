---
name: hyperslides-design
description: >
  Use when planning or visually refining a HyperSlides presentation: audience, purpose, narrative,
  slide sequence, hierarchy, grid, spacing, typography, color, density, imagery, accessibility, and
  Studio review. Guidance is constrained to the browser-native elements supported by HyperSlides.
license: Apache-2.0
---

# HyperSlides design

Plan the communication before decorating slides. Use [the review checklist](references/review-checklist.md) before final export.

## Build the story

1. State the audience, purpose, delivery context, and action the deck should produce.
2. Write a one-sentence through-line for the whole deck.
3. Give each slide one job and one takeaway.
4. Use slide names and order to make the argument inspectable in source.
5. Remove repeated points before shrinking type.

## Compose with current primitives

Use text, rectangles, rounded rectangles, ellipses, lines, images, and the supported declarative entrance-animation presets. Build simple diagrams from these primitives when they remain clear and maintainable. If the design truly requires charts, tables, groups, arbitrary animation scripts, or arbitrary template import, surface the unsupported requirement instead of faking it with a screenshot.

## Visual system

- Choose a consistent grid and margins before placing elements.
- Keep alignment intentional; repeated objects should share edges, centers, sizes, and gaps.
- Establish a compact type scale such as display, heading, body, and annotation.
- Keep body text at least 18pt when possible; text below 12pt triggers a warning.
- Use one dominant accent and sufficient foreground/background contrast.
- Prefer whitespace over ornamental filler.
- Use theme fonts and colors for deck-wide decisions; reserve inline overrides for real exceptions.
- Keep slide density appropriate for presentation viewing, not document reading.

## Maintainability and accessibility

- Prefer browser-native text and shapes over image-based labels or diagrams.
- Use images for photographic or externally rendered content, not entire composed slides.
- Provide useful alt text for meaningful images; mark decorative images explicitly.
- Mark intended layering with `allowOverlap` and decorative layers with `decorative` so warnings retain signal.
- Do not infer final visual fidelity from the JSON or Studio canvas alone.

## Review in Studio

Use Studio after source structure is valid. Review sequence, hierarchy, clipping, alignment, spacing, and rough wrapping. Save visual edits back to source, run checks, and export again. Open the self-contained export in current target browsers for final font, wrapping, responsive-fit, navigation, fullscreen, and print review.
