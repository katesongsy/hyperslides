import {
  checkProject,
  type CheckReport,
  type ResolvedProjectSnapshot,
} from "@hyperslides/core";
import { projectFileExists } from "@hyperslides/core/node";
import { exportProject, type ExportResult } from "@hyperslides/pptx";

export class CheckedExportError extends Error {
  readonly code = "export.check-failed";
  constructor(public readonly report: CheckReport) {
    super(`Export blocked by ${report.errors} check error(s)`);
    this.name = "CheckedExportError";
  }
}

export interface CheckedExportDependencies {
  check?: typeof checkProject;
  export?: typeof exportProject;
  assetExists?: (path: string) => boolean | Promise<boolean>;
}

export interface CheckedExportResult {
  report: CheckReport;
  export: ExportResult;
}

function assertDeepFrozen(value: unknown, seen = new WeakSet<object>()): void {
  if (typeof value !== "object" || value === null) return;
  if (seen.has(value)) return;
  seen.add(value);
  if (!Object.isFrozen(value))
    throw new Error("Resolved export snapshot must be frozen");
  for (const item of Object.values(value)) assertDeepFrozen(item, seen);
}

export async function runCheckedExport(
  snapshot: ResolvedProjectSnapshot,
  outputFile: string,
  dependencies: CheckedExportDependencies = {},
): Promise<CheckedExportResult> {
  assertDeepFrozen(snapshot);
  const check = dependencies.check ?? checkProject;
  const exporter = dependencies.export ?? exportProject;
  const assetExists =
    dependencies.assetExists ??
    ((path: string) => projectFileExists(snapshot.root, path));
  const report = await check(snapshot, { assetExists });
  if (report.errors) throw new CheckedExportError(report);
  return { report, export: await exporter(snapshot, outputFile) };
}
