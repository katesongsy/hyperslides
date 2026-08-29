---
name: hyperslides
description: >
  Mandatory entry point for creating, editing, inspecting, validating, previewing, or exporting
  editable PowerPoint decks with HyperSlides. Use when a user asks for a PPTX, presentation, pitch
  deck, slide deck, or changes to a HyperSlides JSON project. Routes project-format, CLI, and design
  work while preserving native PowerPoint editability.
license: Apache-2.0
---

# HyperSlides entry point

Use HyperSlides when the deliverable is an editable `.pptx`, not a screenshot deck or browser-only presentation.

## Start from project state

1. Look for `hyperslides.json` in the requested directory.
2. If it exists, read the manifest and referenced slide JSON before changing anything. Resume those files as the source of truth.
3. If it does not exist, establish the audience, purpose, aspect ratio, and desired slide sequence, then scaffold with the CLI.
4. Never treat an exported `.pptx` as canonical source. PowerPoint edits do not round-trip into the JSON project in the current release.

Read [the workflow](references/workflow.md) before starting a creation or revision pass.

## Load the owning skills

- Use `/hyperslides-core` for the JSON model, assets, native-object rules, safe edits, and diagnostics.
- Use `/hyperslides-cli` for `init`, `check`, `migrate`, `preview`, variables, and `export` commands.
- Use `/hyperslides-design` when planning or revising story, hierarchy, layout, typography, color, density, or accessibility.

For a normal deck request, load all three. After routing, let the owning skill govern its domain instead of duplicating instructions here.

## Non-negotiable rules

- The project JSON is the project. CLI, Studio, checks, and export consume canonical project files; `hyperslides.intent.json` is workflow-only.
- Preserve stable deck, slide, and element IDs unless the user explicitly requests a structural replacement.
- Prefer native PowerPoint text and shapes. Images remain image objects; never rasterize a whole slide as a hidden fallback.
- Use only currently supported elements: text, rectangle, rounded rectangle, ellipse, line, and image.
- Run `check` after source changes and before export. Resolve errors; review warnings rather than suppressing them blindly.
- Open Studio for visual review when layout matters. Studio is approximate; PowerPoint remains the fidelity authority.
- Do not claim support for arbitrary PPTX import, charts, tables, groups, animations, slide masters, template registries, interactive fragments/branches, matrix export, or binary round-trip editing.
