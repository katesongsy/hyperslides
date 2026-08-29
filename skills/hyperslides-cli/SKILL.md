---
name: hyperslides-cli
description: >
  Use the HyperSlides CLI workflow for scaffolding, validating, visually previewing, and exporting
  editable PPTX projects. Covers init, check, preview, export, JSON output, strict mode, overwrite
  behavior, variables, migrate, command resolution in the monorepo, pack smoke, and output verification. Also use for CLI failures.
license: Apache-2.0
---

# HyperSlides CLI

Read [the command reference](references/command-reference.md) before running a command whose flags are not already clear.

## Resolve the command

Use the project's documented wrapper when one exists.

- Inside the HyperSlides monorepo: `npm run cli -- <command>`.
- After the npm CLI is published: `npx hyperslides <command>`.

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
7. **Verify** the output exists, is non-empty, and reports successful OOXML verification.
8. For a release-quality claim, open the file in current Microsoft PowerPoint. The CLI does not prove pixel fidelity or absence of application-specific repair warnings.

## Failure rules

- Do not export through checker errors.
- Do not use `--overwrite` unless replacement is intended.
- A revision conflict means another writer changed the slide. Reload; never force stale state over the source.
- Preview is not an import path for arbitrary PPTX files.
- Do not hand-edit OOXML to bypass a model or checker limitation.
