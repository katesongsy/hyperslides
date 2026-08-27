import type { Bounds } from "./schema.js";

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface Diagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  filePath?: string;
  slideId?: string;
  elementId?: string;
  bounds?: Bounds;
  hint?: string;
}

export interface CheckReport {
  diagnostics: Diagnostic[];
  errors: number;
  warnings: number;
}

export function summarizeDiagnostics(diagnostics: Diagnostic[]): CheckReport {
  return {
    diagnostics,
    errors: diagnostics.filter((item) => item.severity === "error").length,
    warnings: diagnostics.filter((item) => item.severity === "warning").length,
  };
}
