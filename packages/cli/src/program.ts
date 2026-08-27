import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { Command } from "commander";
import openBrowser from "open";
import {
  checkProject,
  type CheckReport,
  type Diagnostic,
} from "@hyperslides/core";
import { loadProject, projectFileExists } from "@hyperslides/core/node";
import { exportProject } from "@hyperslides/pptx";
import { initProject } from "./init.js";
import { startPreviewServer } from "./server.js";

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

async function runSafely(
  command: string,
  json: boolean,
  action: () => Promise<void>,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (json)
      console.log(
        JSON.stringify({
          ok: false,
          command,
          error: { code: "command.failed", message },
        }),
      );
    else console.error(`Error: ${message}`);
    process.exitCode = 1;
  }
}

export function createProgram(): Command {
  const program = new Command()
    .name("hyperslides")
    .description("Create native, editable PPTX decks from shared JSON source")
    .version("0.1.0");

  program
    .command("init")
    .argument("[directory]", "project directory", "my-deck")
    .option("--name <title>")
    .option("--layout <layout>", "wide or standard", "wide")
    .option("--json")
    .action(async (directory, options) => {
      await runSafely("init", !!options.json, async () => {
        if (!["wide", "standard"].includes(options.layout))
          throw new Error("--layout must be wide or standard");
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
    .option("--json")
    .action(async (directory, options) => {
      await runSafely("check", !!options.json, async () => {
        const project = await loadProject(directory);
        const report = await checkProject(project, {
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
    .option("--json")
    .action(async (directory, options) => {
      await runSafely("export", !!options.json, async () => {
        const project = await loadProject(directory);
        const report = await checkProject(project, {
          assetExists: (path) => projectFileExists(project.root, path),
        });
        if (report.errors)
          throw new Error(`Export blocked by ${report.errors} check error(s)`);
        const output = resolve(
          options.output ??
            resolve(project.root, "renders", `${project.manifest.id}.pptx`),
        );
        try {
          await access(output);
          if (!options.overwrite)
            throw new Error(`Output exists; use --overwrite: ${output}`);
        } catch (error) {
          if (
            error instanceof Error &&
            error.message.startsWith("Output exists")
          )
            throw error;
        }
        const data = await exportProject(project, output);
        if (options.json) jsonEnvelope("export", data, report.diagnostics);
        else
          console.log(
            `Exported ${data.slideCount} slides to ${data.outputFile}`,
          );
      });
    });

  program
    .command("preview")
    .argument("[directory]", "project directory", ".")
    .option("--host <host>", "listen host", "127.0.0.1")
    .option("--port <port>", "listen port", "4100")
    .option("--no-open")
    .action(async (directory, options) => {
      await runSafely("preview", false, async () => {
        const server = await startPreviewServer(
          directory,
          options.host,
          Number(options.port),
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
