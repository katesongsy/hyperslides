---
name: hyperslides-cli
description: >
  Use the HyperSlides CLI workflow for scaffolding, validating, visually previewing, and exporting
  self-contained HTML slideshow projects. Covers init, check, preview, export, JSON output, strict
  mode, overwrite behavior, variables, migrate, monorepo command resolution, pack smoke, and output verification.
license: Apache-2.0
---

# HyperSlides CLI

Read [the command reference](references/command-reference.md) before running a command whose flags are not already clear.

## Resolve the command

Use the project's documented wrapper when one exists.

- Inside the HyperSlides monorepo: `npm run cli -- <command>`.
- After the npm CLI is published: `npx @hyperslides/cli <command>`.

Do not claim the npm CLI is currently available as a standalone public package. Agent Skills installation is independent from npm CLI publication.

## Development loop

```bash
npm run cli -- init my-deck --name "My Deck" --layout wide
npm run cli -- check my-deck --strict
npm run cli -- preview my-deck --no-open
npm run cli -- export my-deck
```

1. **Initialize** a new project only when `hyperslides.json` does not already exist.
2. **Author** the manifest and slide JSON using `/hyperslides-core`.
3. **Check** after structural edits. Use `--json` for automation and `--strict` when warnings must fail.
4. **Preview** in Studio for visual edits and review. Keep the process alive until review is finished.
5. **Migrate explicitly** with `hyperslides migrate` before using v2-only variables or bindings on old projects.
6. **Check again**, then export. Export already blocks checker errors.
7. **Verify** the `.html` output exists, is non-empty, and reports `selfContained: true` in JSON mode.
8. For a release-quality claim, open the file directly and offline in current target browsers; test navigation, fullscreen, layout, and print output.

## Failure rules

- Do not export through checker errors.
- Do not use `--overwrite` unless replacement is intended.
- Export paths must end in `.html`.
- A revision conflict means another writer changed the slide. Reload; never force stale state over the source.
- Preview is not an import path for arbitrary HTML files.
- Do not hand-edit a generated deck as a substitute for changing source JSON.
