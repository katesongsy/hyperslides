# Validation notes

Automated tests cover versioned schemas, compatible v1 reads/version-preserving writes, explicit migration, variable resolution, operation preflight/history support, diagnostics, native OOXML export, starter init, and workflow isolation of `hyperslides.intent.json`.

Run before review:

```bash
npm run format:check
npm run typecheck
npm test
npm run test:pack
npm run release:check
```

`test:pack` uses local tarballs installed into a fresh consumer with scripts disabled. It verifies CLI version/init/check/export, variables-file export, v1 migration, non-empty PPTX outputs, and intent isolation.

Manual release checks remain required: open generated PPTX files in current Microsoft PowerPoint without repair prompts, confirm text/shapes/images are editable, exercise Studio undo/redo/conflict clearing/binding rejection/keyboard shortcuts/agent context, and review ambiguous contrast cases visually.
