import assert from "node:assert/strict";
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  EXPECTED_SKILLS,
  lintSkillsRoot,
  parseFrontmatter,
  validateSkillBundle,
} from "./lint-skills.mjs";

async function writeNested(file, content) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

async function bundle(name, skillContent, references = {}) {
  const root = await mkdtemp(join(tmpdir(), "hyperslides-skill-"));
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "SKILL.md"), skillContent);
  for (const [path, content] of Object.entries(references))
    await writeNested(join(dir, path), content);
  return dir;
}

function skillSource(name, body = "") {
  return `---
name: ${name}
description: >
  Use this example when validating a local Agent Skills package.
license: Apache-2.0
---

${body}
`;
}

const validSkill = skillSource(
  "example-skill",
  "Read [the reference](references/guide.md).",
);

test("parses folded YAML frontmatter", () => {
  assert.deepEqual(parseFrontmatter(validSkill), {
    name: "example-skill",
    description:
      "Use this example when validating a local Agent Skills package.",
    license: "Apache-2.0",
  });
});

test("preserves YAML scalar types so null descriptions fail validation", async () => {
  const parsed = parseFrontmatter(`---
name: typed-skill
description: null
---
`);
  assert.equal(parsed.description, null);
  const dir = await bundle(
    "typed-skill",
    `---
name: typed-skill
description: null
---
`,
  );
  assert.match(
    validateSkillBundle(dir).join("\n"),
    /description must be a non-empty string/,
  );
});

test("rejects malformed quoted YAML scalars", async () => {
  const dir = await bundle(
    "quoted-skill",
    `---
name: quoted-skill
description: "unterminated
---
`,
  );
  assert.match(
    validateSkillBundle(dir).join("\n"),
    /unterminated double-quoted scalar/,
  );
});

test("rejects malformed single-quoted YAML scalars", async () => {
  const dir = await bundle(
    "single-quoted-skill",
    `---
name: single-quoted-skill
description: 'it's broken'
---
`,
  );
  assert.match(
    validateSkillBundle(dir).join("\n"),
    /invalid single-quoted scalar/,
  );
});

test("accepts a valid bundle with an internal relative link", async () => {
  const dir = await bundle("example-skill", validSkill, {
    "references/guide.md": "# Guide\n",
  });
  assert.deepEqual(validateSkillBundle(dir), []);
});

test("rejects unsupported keys, name mismatch, and an escaping link", async () => {
  const dir = await bundle(
    "wrong-directory",
    `---
name: Example_Skill
description: Valid description.
category: slides
---

Read [outside](../outside.md).
`,
  );
  const violations = validateSkillBundle(dir).join("\n");
  assert.match(violations, /unsupported frontmatter key: category/);
  assert.match(violations, /name must use lowercase/);
  assert.match(violations, /must match directory/);
  assert.match(violations, /relative link escapes bundle/);
});

test("rejects an overlong description and a missing linked file", async () => {
  const dir = await bundle(
    "long-skill",
    `---
name: long-skill
description: ${"x".repeat(1025)}
---

Read [missing](references/missing.md).
`,
  );
  const violations = validateSkillBundle(dir).join("\n");
  assert.match(violations, /description exceeds 1024/);
  assert.match(violations, /linked file does not exist/);
});

test("scans links in reference markdown, not only SKILL.md", async () => {
  const dir = await bundle(
    "reference-links",
    skillSource("reference-links", "Read [guide](references/guide.md)."),
    { "references/guide.md": "Read [outside](../../outside.md).\n" },
  );
  assert.match(
    validateSkillBundle(dir).join("\n"),
    /relative link escapes bundle/,
  );
});

test("rejects escaping reference-style Markdown links", async () => {
  const dir = await bundle(
    "reference-style",
    skillSource("reference-style", "Read [guide](references/guide.md)."),
    {
      "references/guide.md":
        "Read [outside][target].\n\n[target]: ../../outside.md\n",
    },
  );
  assert.match(
    validateSkillBundle(dir).join("\n"),
    /relative link escapes bundle/,
  );
});

test("rejects symlinks inside a skill bundle", async () => {
  const dir = await bundle("symlink-skill", skillSource("symlink-skill"));
  const outside = join(
    await mkdtemp(join(tmpdir(), "hyperslides-outside-")),
    "outside.md",
  );
  await writeFile(outside, "# Outside\n");
  await mkdir(join(dir, "references"));
  await symlink(outside, join(dir, "references", "outside.md"));
  assert.match(validateSkillBundle(dir).join("\n"), /symlinks are not allowed/);
});

test("root lint catches missing SKILL.md and unexpected bundles", async () => {
  const root = await mkdtemp(join(tmpdir(), "hyperslides-skills-root-"));
  for (const name of EXPECTED_SKILLS) {
    const dir = join(root, name);
    await mkdir(dir, { recursive: true });
    if (name !== "hyperslides-design")
      await writeFile(join(dir, "SKILL.md"), skillSource(name));
  }
  await mkdir(join(root, "unexpected-skill"));
  await writeFile(
    join(root, "unexpected-skill", "SKILL.md"),
    skillSource("unexpected-skill"),
  );
  const result = lintSkillsRoot(root);
  const violations = result.violations.join("\n");
  assert.match(violations, /unexpected skill directory: unexpected-skill/);
  assert.match(violations, /hyperslides-design\/SKILL.md: missing SKILL.md/);
});
