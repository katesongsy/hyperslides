# HyperSlides workflow

## New deck

1. Capture the audience, purpose, delivery context, aspect ratio, and desired outcome.
2. Outline one message per slide before styling.
3. Scaffold the project with `hyperslides init`.
4. Read `hyperslides.json` and the generated slide files.
5. Edit the JSON using `/hyperslides-core` and `/hyperslides-design`.
6. Run `hyperslides check` during structural iteration.
7. Open `hyperslides preview` and review the browser Studio.
8. Run the final check, export the PPTX, and verify the output exists and is non-empty.
9. For release-quality delivery, open the file in current Microsoft PowerPoint and inspect editability, wrapping, fonts, and repair warnings.

## Existing project

1. Read the manifest and every slide reference involved in the request.
2. Preserve source order, IDs, units, and theme tokens.
3. Make the smallest source edit that satisfies the request.
4. Run checks and review any new warnings.
5. Re-export only after the source passes.

## Stop and clarify when

- The user expects an existing arbitrary PPTX to be imported or round-tripped.
- The requested design requires unsupported charts, tables, groups, animations, or slide masters.
- Brand fonts or assets are required but unavailable.
- The requested density cannot fit legibly in the chosen aspect ratio.
