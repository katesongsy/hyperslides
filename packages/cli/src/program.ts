import { access } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, resolve } from "node:path";
import { Command } from "commander";
import openBrowser from "open";
import {
  checkProject,
  resolveProject,
  type CheckReport,
  type Diagnostic,
  type ResolvedProjectSnapshot,
} from "@hyperslides/core";
import {
  loadProject,
  loadVariableOverrides,
  migrateProject,
  projectFileExists,
  type ProjectValidationError,
} from "@hyperslides/core/node";
import { initProject } from "./init.js";
import { CheckedExportError, runCheckedExport } from "./export-flow.js";
import { startPreviewServer } from "./server.js";

const packageJson = createRequire(import.meta.url)("../package.json") as {
  version: string;
};

class CliCommandError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = "CliCommandError";
  }
}

function jsonEnvelope(
  command: string,
  data: unknown,
  diagnostics?: Diagnostic[],
) {
  console.log(
    JSON.stringify({
      ok: true,
      command,
      data,
      ...(diagnostics ? { diagnostics } : {}),
    }),
  );
}

function printReport(report: CheckReport): void {
  if (!report.diagnostics.length) console.log("✓ No issues found");
  for (const item of report.diagnostics) {
    const location = [item.slideId, item.elementId].filter(Boolean).join(" / ");
    console.log(
      `${item.severity === "error" ? "✗" : "!"} ${item.code}${location ? ` (${location})` : ""}: ${item.message}`,
    );
  }
  console.log(`${report.errors} error(s), ${report.warnings} warning(s)`);
}

function stableError(error: unknown): {
  code: string;
  message: string;
  hint?: string;
  details?: unknown;
} {
  if (error instanceof CheckedExportError)
    return {
      code: error.code,
      message: error.message,
      details: {
        errors: error.report.errors,
        warnings: error.report.warnings,
        diagnostics: error.report.diagnostics,
      },
    };
  if (error instanceof CliCommandError)
    return {
      code: error.code,
      message: error.message,
      ...(error.hint ? { hint: error.hint } : {}),
    };
  const candidate = error as {
    code?: unknown;
    hint?: unknown;
    source?: unknown;
    issues?: unknown;
    name?: unknown;
    message?: unknown;
  };
  const message = error instanceof Error ? error.message : String(error);
  if (typeof candidate.code === "string")
    return {
      code: candidate.code,
      message,
      ...(typeof candidate.hint === "string" ? { hint: candidate.hint } : {}),
    };
  if (candidate.name === "ProjectValidationError")
    return {
      code: "project.validation",
      message,
      details: {
        source: (error as ProjectValidationError).source,
        issues: (error as ProjectValidationError).issues,
      },
    };
  if (candidate.name === "SchemaMigrationRequiredError")
    return {
      code: "schema.migration-required",
      message,
      hint: "Run hyperslides migrate <directory>.",
    };
  if (candidate.name === "ProjectMigrationRollbackError")
    return { code: "migration.rollback-incomplete", message };
  return { code: "command.failed", message };
}

async function runSafely(
  command: string,
  json: boolean,
  action: () => Promise<void>,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    const envelope = stableError(error);
    if (json)
      console.log(
        JSON.stringify({
          ok: false,
          command,
          error: envelope,
        }),
      );
    else {
      console.error(`Error [${envelope.code}]: ${envelope.message}`);
      if (envelope.hint) console.error(`Hint: ${envelope.hint}`);
    }
    process.exitCode = 1;
  }
}

async function loadResolvedProject(
  directory: string,
  variablesFile?: string,
): Promise<{
  project: Awaited<ReturnType<typeof loadProject>>;
  resolved: ResolvedProjectSnapshot;
}> {
  const project = await loadProject(directory);
  const overrides = variablesFile
    ? await loadVariableOverrides(
        resolve(variablesFile),
        project.manifest.variables,
      )
    : undefined;
  return {
    project,
    resolved: resolveProject(project, overrides, {
      ...(variablesFile ? { requestedFeature: "variables-file" as const } : {}),
    }),
  };
}

async function assertCanWriteOutput(
  output: string,
  overwrite?: boolean,
): Promise<void> {
  try {
    await access(output);
    if (!overwrite)
      throw new CliCommandError(
        "export.output-exists",
        `Output exists; use --overwrite: ${output}`,
      );
  } catch (error) {
    if (error instanceof CliCommandError) throw error;
  }
}

export function createProgram(): Command {
  const program = new Command()
    .name("hyperslides")
    .description("Create portable HTML slide decks from shared JSON source")
    .version(packageJson.version);

  program
    .command("init")
    .argument("[directory]", "project directory", "my-deck")
    .option("--name <title>")
    .option("--layout <layout>", "wide or standard", "wide")
    .option("--json")
    .action(async (directory, options) => {
      await runSafely("init", !!options.json, async () => {
        if (!["wide", "standard"].includes(options.layout))
          throw new CliCommandError(
            "command.invalid-option",
            "--layout must be wide or standard",
          );
        const data = await initProject(directory, {
          name: options.name,
          layout: options.layout,
        });
        if (options.json) jsonEnvelope("init", data);
        else console.log(`Created HyperSlides project at ${data.directory}`);
      });
    });

  program
    .command("check")
    .argument("[directory]", "project directory", ".")
    .option("--strict", "treat warnings as errors")
    .option("--variables <file>", "schema v2 variables override file")
    .option("--json")
    .action(async (directory, options) => {
      await runSafely("check", !!options.json, async () => {
        const { project, resolved } = await loadResolvedProject(
          directory,
          options.variables,
        );
        const report = await checkProject(resolved, {
          assetExists: (path) => projectFileExists(project.root, path),
        });
        if (options.json)
          jsonEnvelope(
            "check",
            { errors: report.errors, warnings: report.warnings },
            report.diagnostics,
          );
        else printReport(report);
        if (report.errors || (options.strict && report.warnings))
          process.exitCode = 1;
      });
    });

  program
    .command("export")
    .argument("[directory]", "project directory", ".")
    .option("-o, --output <file>")
    .option("--overwrite")
    .option("--variables <file>", "schema v2 variables override file")
    .option("--json")
    .action(async (directory, options) => {
      await runSafely("export", !!options.json, async () => {
        const { project, resolved } = await loadResolvedProject(
          directory,
          options.variables,
        );
        const output = resolve(
          options.output ??
            resolve(project.root, "renders", `${project.manifest.id}.html`),
        );
        if (extname(output).toLowerCase() !== ".html")
          throw new CliCommandError(
            "export.invalid-output-extension",
            `HTML export output must use the .html extension: ${output}`,
          );
        await assertCanWriteOutput(output, options.overwrite);
        const data = await runCheckedExport(resolved, output, {
          assetExists: (path) => projectFileExists(project.root, path),
        });
        if (options.json)
          jsonEnvelope("export", data.export, data.report.diagnostics);
        else
          console.log(
            `Exported ${data.export.slideCount} slides to ${data.export.outputFile}`,
          );
      });
    });

  program
    .command("migrate")
    .argument("[directory]", "project directory", ".")
    .option("--json")
    .action(async (directory, options) => {
      await runSafely("migrate", !!options.json, async () => {
        const data = await migrateProject(directory);
        if (options.json) jsonEnvelope("migrate", data);
        else if (data.changed)
          console.log(
            `Migrated ${data.files.length} file(s) to schema v${data.schemaVersion}. Revision: ${data.revision}`,
          );
        else
          console.log(
            `Project is already schema v${data.schemaVersion}. Revision: ${data.revision}`,
          );
      });
    });

  program
    .command("preview")
    .argument("[directory]", "project directory", ".")
    .option("--host <host>", "listen host", "127.0.0.1")
    .option("--port <port>", "listen port", "4100")
    .option("--variables <file>", "schema v2 variables override file")
    .option("--no-open")
    .action(async (directory, options) => {
      await runSafely("preview", false, async () => {
        const server = await startPreviewServer(
          directory,
          options.host,
          Number(options.port),
          { variablesFile: options.variables },
        );
        console.log(`HyperSlides Studio: ${server.url}`);
        if (options.open) await openBrowser(server.url);
        const close = async () => {
          await server.close();
          process.exit(0);
        };
        process.once("SIGINT", close);
        process.once("SIGTERM", close);
      });
    });

  return program;
}
