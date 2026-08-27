# CLI command reference

The installed command name is `hyperslides`. In this monorepo, replace it with `npm run cli --`.

## Initialize

```bash
hyperslides init [directory] [--name <title>] [--layout wide|standard] [--json]
```

Defaults: directory `my-deck`, layout `wide`.

## Check

```bash
hyperslides check [directory] [--strict] [--json]
```

Defaults to the current directory. Errors exit non-zero. `--strict` also makes warnings exit non-zero. JSON mode returns an envelope with counts and structured diagnostics.

## Preview

```bash
hyperslides preview [directory] [--host <host>] [--port <port>] [--no-open]
```

Defaults: current directory, host `127.0.0.1`, port `4100`, browser opening enabled. The process stays alive until interrupted. Studio reads and writes the same slide JSON through revision-checked operations.

## Export

```bash
hyperslides export [directory] [-o <file>] [--overwrite] [--json]
```

The default output is `renders/<deck-id>.pptx` inside the project. Existing output requires `--overwrite`. Export runs checks and refuses errors before creating the PPTX.

## Verification boundary

The exporter verifies the OOXML package and native object counts. It does not run LibreOffice or Microsoft PowerPoint automatically.
