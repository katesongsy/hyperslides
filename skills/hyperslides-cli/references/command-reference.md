# CLI command reference

The installed command name is `hyperslides`. In this monorepo, replace it with `npm run cli --`.

## Initialize

```bash
hyperslides init [directory] [--name <title>] [--layout wide|standard] [--json]
```

Creates schema v2 project files and `hyperslides.intent.json`. Defaults: directory `my-deck`, layout `wide`.

## Check

```bash
hyperslides check [directory] [--strict] [--variables <file>] [--json]
```

Errors exit non-zero. `--strict` also makes warnings fail. `--variables` resolves one schema v2 override file against the manifest declarations.

## Migrate

```bash
hyperslides migrate [directory] [--json]
```

Explicitly upgrades readable v1/mixed projects to schema v2. Migration validates first, writes slides before the manifest, reports changed files, and changes revisions.

## Preview

```bash
hyperslides preview [directory] [--host <host>] [--port <port>] [--variables <file>] [--no-open]
```

Studio reads resolved literals and writes revision-checked operations. The API exposes source/resolution revisions, binding paths, advisory preflight, authoritative inverse operations for undo/redo, and agent context data.

## Export

```bash
hyperslides export [directory] [-o <file>] [--overwrite] [--variables <file>] [--json]
```

Default output is `renders/<deck-id>.html`. Custom outputs must use `.html`. Export resolves once, runs checks and refuses errors, then passes that exact resolved snapshot to self-contained HTML generation. Existing output requires `--overwrite`.

The generated file opens directly through `file://` in a modern browser. It embeds all CSS, JavaScript, slide markup, and image bytes, and provides controls for navigation, fullscreen, responsive fitting, touch swipe, and printing one slide per page.

## Verification boundary

The exporter reports byte size, self-containment, and unique embedded-image count. Tests inspect the generated security, markup, asset, and navigation contracts. They do not prove pixel-identical output in every browser or support template registry, fragments, conditionals, or matrix exports.
