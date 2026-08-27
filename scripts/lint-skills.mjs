#!/usr/bin/env node

import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import {
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_KEYS = new Set([
  "name",
  "description",
  "license",
  "allowed-tools",
  "metadata",
]);
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const EXPECTED_SKILLS = [
  "hyperslides",
  "hyperslides-cli",
  "hyperslides-core",
  "hyperslides-design",
];

function parseScalar(raw) {
  const value = raw.trim();
  if (!value) return null;
  const startsDouble = value.startsWith('"');
  const endsDouble = value.endsWith('"');
  if (startsDouble !== endsDouble)
    throw new Error("unterminated double-quoted scalar");
  if (startsDouble) {
    try {
      return JSON.parse(value);
    } catch {
      throw new Error("invalid double-quoted scalar");
    }
  }
  const startsSingle = value.startsWith("'");
  const endsSingle = value.endsWith("'");
  if (startsSingle !== endsSingle)
    throw new Error("unterminated single-quoted scalar");
  if (startsSingle) {
    const inner = value.slice(1, -1);
    let parsed = "";
    for (let index = 0; index < inner.length; index++) {
      if (inner[index] !== "'") {
        parsed += inner[index];
        continue;
      }
      if (inner[index + 1] !== "'")
        throw new Error("invalid single-quoted scalar");
      parsed += "'";
      index++;
    }
    return parsed;
  }
  if (/^(?:null|~)$/i.test(value)) return null;
  if (/^(?:true|false)$/i.test(value)) return value.toLowerCase() === "true";
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value))
    return Number(value);
  const startsArray = value.startsWith("[");
  const endsArray = value.endsWith("]");
  if (startsArray !== endsArray) throw new Error("unterminated flow sequence");
  if (startsArray) {
    const body = value.slice(1, -1).trim();
    return body ? body.split(",").map((item) => parseScalar(item)) : [];
  }
  const startsObject = value.startsWith("{");
  const endsObject = value.endsWith("}");
  if (startsObject !== endsObject) throw new Error("unterminated flow mapping");
  if (startsObject) return { inline: value };
  if (value.includes(": ")) throw new Error("invalid unquoted colon in scalar");
  return value;
}

export function parseFrontmatter(content) {
  const normalized = content.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) throw new Error("missing YAML frontmatter");
  const lines = (match[1] ?? "").split("\n");
  const data = {};

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line?.trim() || line.trimStart().startsWith("#")) continue;
    const field = line.match(/^([A-Za-z][A-Za-z0-9-]*):(?:\s*(.*))?$/);
    if (!field) throw new Error(`unsupported YAML at line ${index + 2}`);
    const [, key, rawValue = ""] = field;
    if (Object.hasOwn(data, key))
      throw new Error(`duplicate frontmatter key: ${key}`);

    if ([">", ">-", "|", "|-"].includes(rawValue.trim())) {
      const block = [];
      while (index + 1 < lines.length && /^\s+/.test(lines[index + 1] ?? "")) {
        index++;
        block.push((lines[index] ?? "").trim());
      }
      data[key] = rawValue.trim().startsWith(">")
        ? block.filter(Boolean).join(" ")
        : block.join("\n");
    } else {
      data[key] = parseScalar(rawValue);
    }
  }
  return data;
}

function escapes(root, target) {
  const rel = relative(root, target);
  return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
}

function markdownTargets(content) {
  const targets = [];
  const withoutFences = content.replace(/^```[\s\S]*?^```/gm, "");
  for (const match of withoutFences.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const raw = match[1]?.trim();
    if (raw) targets.push(raw);
  }
  // Validate every reference definition, whether its label is used or not.
  // This covers standard `[text][label]` links whose destination appears later
  // as `[label]: references/file.md`.
  for (const match of withoutFences.matchAll(
    /^\s*\[[^\]]+\]:\s*(<[^>]+>|\S+)/gm,
  )) {
    const raw = match[1]?.trim();
    if (raw) targets.push(raw);
  }
  return targets;
}

function collectBundleFiles(bundleRoot, violations) {
  const files = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) {
        violations.push(`${path}: symlinks are not allowed in skill bundles`);
        continue;
      }
      if (info.isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(bundleRoot);
  return files.sort();
}

function validateMarkdownLinks(
  markdownFile,
  bundleRoot,
  realBundleRoot,
  violations,
) {
  const content = readFileSync(markdownFile, "utf8");
  for (const rawTarget of markdownTargets(content)) {
    if (rawTarget.startsWith("#") || /^(?:https?:|mailto:)/i.test(rawTarget))
      continue;
    const targetWithoutTitle = rawTarget.replace(/\s+["'][^"']*["']$/, "");
    const pathPart = targetWithoutTitle.split(/[?#]/, 1)[0] ?? "";
    if (!pathPart) continue;
    let decoded;
    try {
      decoded = decodeURIComponent(pathPart.replace(/^<|>$/g, ""));
    } catch {
      violations.push(`${markdownFile}: invalid encoded link: ${rawTarget}`);
      continue;
    }
    if (isAbsolute(decoded)) {
      violations.push(
        `${markdownFile}: relative link must stay inside bundle: ${rawTarget}`,
      );
      continue;
    }
    const target = resolve(dirname(markdownFile), decoded);
    if (escapes(bundleRoot, target)) {
      violations.push(
        `${markdownFile}: relative link escapes bundle: ${rawTarget}`,
      );
      continue;
    }
    if (!existsSync(target)) {
      violations.push(
        `${markdownFile}: linked file does not exist: ${rawTarget}`,
      );
      continue;
    }
    const realTarget = realpathSync(target);
    if (escapes(realBundleRoot, realTarget))
      violations.push(
        `${markdownFile}: linked file resolves outside bundle: ${rawTarget}`,
      );
  }
}

export function validateSkillBundle(skillDir) {
  const violations = [];
  const bundleRoot = resolve(skillDir);
  const skillFile = join(bundleRoot, "SKILL.md");
  const directoryName = bundleRoot.split(sep).at(-1);
  if (!existsSync(skillFile)) return [`${skillFile}: missing SKILL.md`];

  const files = collectBundleFiles(bundleRoot, violations);
  const content = readFileSync(skillFile, "utf8");
  let frontmatter;
  try {
    frontmatter = parseFrontmatter(content);
  } catch (error) {
    violations.push(
      `${skillFile}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return violations;
  }

  for (const key of Object.keys(frontmatter)) {
    if (!ALLOWED_KEYS.has(key))
      violations.push(`${skillFile}: unsupported frontmatter key: ${key}`);
  }

  const name = frontmatter.name;
  const description = frontmatter.description;
  if (typeof name !== "string" || !name)
    violations.push(`${skillFile}: name must be a non-empty string`);
  else {
    if (name.length > 64)
      violations.push(`${skillFile}: name exceeds 64 characters`);
    if (!SKILL_NAME.test(name))
      violations.push(
        `${skillFile}: name must use lowercase letters, numbers, and hyphens`,
      );
    if (name !== directoryName)
      violations.push(
        `${skillFile}: name ${name} must match directory ${directoryName}`,
      );
  }
  if (typeof description !== "string" || !description.trim())
    violations.push(`${skillFile}: description must be a non-empty string`);
  else if (description.length > 1024)
    violations.push(`${skillFile}: description exceeds 1024 characters`);
  if ("license" in frontmatter && typeof frontmatter.license !== "string")
    violations.push(`${skillFile}: license must be a string`);

  const realBundleRoot = realpathSync(bundleRoot);
  for (const markdownFile of files.filter(
    (file) => extname(file).toLowerCase() === ".md",
  ))
    validateMarkdownLinks(markdownFile, bundleRoot, realBundleRoot, violations);

  return violations;
}

export function lintSkillsRoot(skillsRoot) {
  if (!existsSync(skillsRoot) || !statSync(skillsRoot).isDirectory()) {
    return {
      files: 0,
      violations: [`${skillsRoot}: skills directory not found`],
    };
  }
  const directories = readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const violations = [];
  for (const expected of EXPECTED_SKILLS) {
    if (!directories.includes(expected))
      violations.push(
        `${skillsRoot}: missing expected skill directory: ${expected}`,
      );
  }
  for (const actual of directories) {
    if (!EXPECTED_SKILLS.includes(actual))
      violations.push(`${skillsRoot}: unexpected skill directory: ${actual}`);
  }
  for (const directory of directories)
    violations.push(...validateSkillBundle(join(skillsRoot, directory)));
  return { files: directories.length, violations };
}

function main() {
  const root = resolve(process.cwd(), "skills");
  const result = lintSkillsRoot(root);
  if (result.violations.length) {
    for (const violation of result.violations) console.error(violation);
    console.error(`\n${result.violations.length} skill lint error(s) found.`);
    process.exitCode = 1;
    return;
  }
  console.log(`Checked ${result.files} skill file(s) — no issues found.`);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) main();
