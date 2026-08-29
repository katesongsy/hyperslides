# Releasing

HyperSlides packages are prepared for public npm publication but are not published yet. Do not announce availability until registry smoke testing succeeds.

## Required local gates

```bash
npm run format:check
npm run typecheck
npm test
npm run test:pack
npm run release:check
```

`test:pack` builds and packs `@hyperslides/core`, `@hyperslides/pptx`, and `hyperslides`, installs the tarballs together into a fresh consumer with install scripts disabled, verifies shipped core schema imports/references, then runs CLI init/check/export/variables/migrate smoke checks and asserts variables-file text in generated slide OOXML.

`release:check` runs `npm audit --omit=dev --json` through `npm run audit:production` before publish dry-runs. High or critical production findings block release. This checkout currently has a known upstream PptxGenJS/image-size high advisory chain; releases must remain blocked until upstream production dependencies remediate it or an approved dependency change removes the high/critical finding. HyperSlides rejects unsupported image paths before export, but that mitigation does not make the production audit clean.

When the audit gate is clean, `release:check` also runs `npm publish --dry-run` for each workspace. Publication order is:

1. `@hyperslides/core`
2. `@hyperslides/pptx`
3. `hyperslides`

## Metadata block

Repository, homepage, and bugs URLs are intentionally not invented in this checkout because no verified remote is configured. Add verified metadata before real publication.

## Post-publication smoke

After publishing exact versions, create a clean project and install only the CLI from the registry at that exact version. Run `hyperslides --version`, `init`, `check --strict`, and `export`, then open the PPTX in current Microsoft PowerPoint to verify there is no repair prompt and objects remain editable.
