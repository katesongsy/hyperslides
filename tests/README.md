# Tests

Automated tests cover versioned schemas, compatible v1 reads/version-preserving writes, explicit migration, variable resolution, operation preflight/history support, diagnostics, self-contained HTML export, starter init, and workflow isolation of `hyperslides.intent.json`.

Run:

```bash
npm run typecheck
npm test
npm run test:pack
npm run audit:production
```

`npm test` builds all workspaces before running Vitest and validates the bundled Agent Skills metadata and links.

`test:pack` uses local tarballs installed into a fresh consumer with scripts disabled. It verifies CLI version/init/check/export, variables-file export, v1 migration, non-empty self-contained HTML output, and intent isolation.

`audit:production` blocks on high or critical production dependency findings.

Manual release checks remain required: open generated HTML files directly and offline in current Chrome, Firefox, and Safari; verify animated cue playback plus Space pause/resume and reverse navigation; test click, touch, fullscreen, responsive fitting, reduced motion, and printing; exercise Studio undo/redo/conflict clearing/binding rejection/keyboard shortcuts/agent context; and review ambiguous contrast cases visually.
