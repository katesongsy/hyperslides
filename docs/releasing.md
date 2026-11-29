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

`test:pack` builds and packs `@hyperslides/core`, `@hyperslides/html`, and `@hyperslides/cli`, installs the tarballs together into a fresh consumer with install scripts disabled, verifies shipped core schema imports/references, then runs CLI init/check/export/variables/migrate smoke checks. It verifies that generated HTML is non-empty, self-contained, contains resolved variable text, and embeds the HyperFrames/GSAP animation runtime from the isolated packed install.

`release:check` runs `npm audit --omit=dev --json` through `npm run audit:production` before publish dry-runs. High or critical production findings block release.

When the audit gate is clean, `release:check` also runs `npm publish --dry-run` for each workspace. Publication order is:

1. `@hyperslides/core`
2. `@hyperslides/html`
3. `@hyperslides/cli`

## Metadata block

Repository, homepage, and bugs URLs point at `github.com/katesongsy/hyperslides`, the verified remote for this checkout, and each workspace carries its own `repository.directory`. Keep them in sync if the remote moves.

## Publication names

All three packages live under the `@hyperslides` npm scope: `@hyperslides/core`, `@hyperslides/html`, `@hyperslides/cli`. The CLI still installs the `hyperslides` binary, so `npm i -g @hyperslides/cli` or `npx @hyperslides/cli` gives the `hyperslides` command. The unscoped `hyperslides` name on npm belongs to an unrelated project and is not ours to publish.

## Post-publication smoke

After publishing exact versions, create a clean project and install only the CLI from the registry at that exact version. Run `hyperslides --version`, `init`, `check --strict`, and `export`. Open the generated `.html` file directly in current Chrome, Firefox, and Safari with network disabled; verify cue progression, Space pause/resume, reverse navigation, fullscreen, image rendering, responsive fitting, reduced-motion settling, and one-slide-per-page printing. Confirm no runtime CDN request occurs.
