---
name: hyperslides
description: >
  Mandatory entry point for creating, editing, inspecting, validating, previewing, or exporting
  self-contained HTML slide decks with HyperSlides. Use when a user asks for an HTML presentation,
  pitch deck, slide deck, browser slideshow, or changes to a HyperSlides JSON project.
license: Apache-2.0
---

# HyperSlides entry point

Use HyperSlides when the deliverable is a portable browser presentation backed by structured, editable JSON source.

## Start from project state

1. Look for `hyperslides.json` in the requested directory.
2. If it exists, read the manifest and referenced slide JSON before changing anything. Resume those files as the source of truth.
3. If it does not exist, establish the audience, purpose, aspect ratio, and desired slide sequence, then scaffold with the CLI.
4. Never treat an exported `.html` file as canonical source. Revise the project JSON and export again.

Read [the workflow](references/workflow.md) before starting a creation or revision pass.

## Load the owning skills

- Use `/hyperslides-core` for the JSON model, assets, browser-lowering rules, safe edits, and diagnostics.
- Use `/hyperslides-cli` for `init`, `check`, `migrate`, `preview`, variables, and `export` commands.
- Use `/hyperslides-design` when planning or revising story, hierarchy, layout, typography, color, density, or accessibility.

For a normal deck request, load all three. After routing, let the owning skill govern its domain instead of duplicating instructions here.

## Non-negotiable rules

- The project JSON is the project. CLI, Studio, checks, and export consume canonical project files; `hyperslides.intent.json` is workflow-only.
- Preserve stable deck, slide, and element IDs unless the user explicitly requests a structural replacement.
- Use supported browser-native primitives: text, rectangle, rounded rectangle, ellipse, line, and image.
- Use images for image content; never rasterize a whole slide as a hidden fallback.
- Run `check` after source changes and before export. Resolve errors; review warnings rather than suppressing them blindly.
- Open Studio for visual review when layout matters, then open the exported file directly in target browsers for final review.
- Do not claim support for arbitrary deck import, charts, tables, groups, arbitrary animation scripts, template registries, interactive branches, matrix export, or round-trip editing of generated HTML.
