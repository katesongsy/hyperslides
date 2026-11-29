# HyperSlides Agent Skills

`skills/` is the single source of truth for the HyperSlides Agent Skills package.

| Skill                | Purpose                                                    |
| -------------------- | ---------------------------------------------------------- |
| `hyperslides`        | Entry router for self-contained browser slide decks        |
| `hyperslides-core`   | Canonical JSON model, safe edits, checks, and lowering     |
| `hyperslides-cli`    | Init, check, preview, export, and verification loop        |
| `hyperslides-design` | Story, hierarchy, layout, visual design, and accessibility |

## Local discovery

From the repository root:

```bash
npx --yes skills add . --list
```

## Local installation

Interactive selection:

```bash
npx --yes skills add .
```

Install the full bundle non-interactively:

```bash
npx --yes skills add . --skill '*' --yes
```

Install selected skills:

```bash
npx --yes skills add . \
  --skill hyperslides \
  --skill hyperslides-core \
  --skill hyperslides-cli \
  --skill hyperslides-design \
  --yes
```

After the repository is public, replace `.` with its GitHub slug:

```bash
npx skills add <owner>/<repo>
```

This package does not maintain `.claude/skills` or `.agents/skills` mirrors. The Skills CLI installs the canonical bundles into supported agents.
